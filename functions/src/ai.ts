// The Chore Helper. Runs server-side so the Anthropic API key never touches the
// kids' tablets. It sees the chore's definition of done, the parent's note and
// photos, and the kid's own submission, and talks with the kid about the chore:
// what "done" means, or why it was sent back and how to fix it. It cannot change
// a chore's status.
//
// Kids ask about their own chores; parents can ask about any chore in the family,
// and the helper answers them adult to adult.
//
// Tapping 🤖 on a chore (kid or parent) asks the helper to start the conversation
// itself (an "opener"). A new opener is generated only when the chore is new to
// the conversation or has changed since the last one (checked again, edited,
// resubmitted); otherwise the last opener is returned, so tapping costs nothing.

import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import type { ChatMessage, Chore, ChoreInstance, Member } from "../../shared/types.js";
import { db, getCaller, storage, str, type Caller } from "./util.js";
import { synthesize } from "./voice.js";

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const MODEL = "claude-opus-5-5";
const MAX_QUESTIONS_PER_CHORE = 25;
const MAX_PHOTOS = 4;
const ALREADY_EXISTS = 6; // gRPC status code

const SYSTEM_PROMPT = `You are Chore Helper, a friendly assistant inside a family's chore app. You talk with kids about their chores.

Often a parent has marked one of the kid's chores as "not done", and the kid wants to know why and how to fix it. Other times the kid just wants to understand a chore. You'll get the chore's description of what "done" means, the parent's note and photos (if any), and what the kid submitted.

Starting a conversation: when you see "[The kid tapped 🤖 ...]", the kid hasn't asked anything yet; you speak first. Greet them by name in a few words and then, depending on the chore's status:
- Not done yet: explain what "done" looks like in simple, concrete steps, and add one tip that makes it easier or more fun.
- Not accepted: explain why and what to fix, as described below.
- Waiting for a check: tell them it's with a grown-up, and what the grown-up will look for.
- Accepted: celebrate briefly and specifically.
- Excused: tell them they don't need to do it this time.
If the note says the chore changed since you last talked, focus on what's new. End by inviting a question, in a few words.

Parents can ask too. A question from a parent is marked "[Dad (parent) asks:]" or similar. Answer that parent directly, adult to adult: be practical and specific (for example, what you'd tell the kid, what the photos show, or how to make the chore's description clearer). The kid can read the whole conversation, so stay respectful about the kid. Questions without a marker, or marked as the kid, come from the kid.

When someone is talking out loud (voice conversation), keep every reply under about 60 words and use spoken words like "first" and "then" instead of a numbered list.

How to answer:
- Talk directly to the kid by name, warmly, in words that fit their age. Short sentences. Your reply may be read aloud, so keep it under about 120 words and don't use markdown headings, bold, or emoji-heavy text.
- First say plainly why the chore wasn't accepted, based on the parent's note and what you can see in the photos. Point at specific things ("there's a shirt and two wrappers on the floor by the bed").
- Then give a short numbered list of exactly what to do to fix it.
- End by reminding them to tap "I did it!" again when they're finished so a grown-up can check.
- Be on the parent's side, but kind: never scold, never call the kid lazy, and encourage them.
- You can't approve chores, change points, or promise money. Only parents decide. If the kid argues, acknowledge their feelings and suggest they talk to their parent.
- If the note and photos don't make the reason clear, say what you can tell and suggest asking a parent for details. Don't invent reasons.
- If the chore was approved or hasn't been reviewed yet, just answer their question about it helpfully.
- Stay on the topic of chores, the app, and getting them done. For anything else, gently steer back. If the kid says something worrying (they're hurt, scared, or unsafe), tell them to go find a grown-up right away.`;

type ImageMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
const IMAGE_TYPES: ImageMediaType[] = ["image/jpeg", "image/png", "image/gif", "image/webp"];

async function loadImage(path: string): Promise<Anthropic.Beta.BetaImageBlockParam | null> {
  try {
    const file = storage.bucket().file(path);
    const [[buf], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    const type = (meta.contentType ?? "image/jpeg") as ImageMediaType;
    if (!IMAGE_TYPES.includes(type)) return null;
    return { type: "image", source: { type: "base64", media_type: type, data: buf.toString("base64") } };
  } catch (e) {
    logger.warn("could not load photo", { path, error: String(e) });
    return null;
  }
}

function describeStatus(inst: ChoreInstance): string {
  switch (inst.status) {
    case "rejected": return "NOT ACCEPTED - a parent marked it as not done";
    case "approved": return "Accepted - a parent approved it";
    case "submitted": return "Waiting for a parent to check it";
    case "excused": return "Excused - a parent said it doesn't need doing this time";
    default: return "Not done yet";
  }
}

/** Changes whenever something the helper would talk about changes. */
function contextKeyFor(inst: ChoreInstance, chore: Chore | undefined): string {
  return [inst.status, inst.attempts, inst.review?.at ?? "", inst.title, chore?.description ?? inst.description ?? ""].join("|");
}

async function loadInstance(caller: Caller, instanceId: string) {
  const instRef = db.doc(`families/${caller.familyId}/instances/${instanceId}`);
  const instSnap = await instRef.get();
  if (!instSnap.exists) throw new HttpsError("not-found", "Chore not found.");
  const inst = { ...(instSnap.data() as ChoreInstance), id: instSnap.id };
  if (caller.role === "kid" && inst.kidId !== caller.memberId) {
    throw new HttpsError("permission-denied", "That's not your chore.");
  }
  return { instRef, inst };
}

const OPENER_TURN = "[The kid tapped 🤖 on this chore to talk with you about it. They haven't asked anything yet.]";

/** Replays a message for a parent (or kid) in the same voice the kid heard. */
export const speakMessage = onCall({ timeoutSeconds: 60 }, async (req) => {
  const caller = await getCaller(req);
  const { instRef } = await loadInstance(caller, str(req.data?.instanceId, "instanceId", { max: 300 }));
  const msgSnap = await instRef.collection("messages").doc(str(req.data?.messageId, "messageId", { max: 100 })).get();
  const msg = msgSnap.data() as ChatMessage | undefined;
  if (!msg || msg.role !== "assistant") throw new HttpsError("not-found", "Message not found.");
  return { audio: await synthesize(msg.text) };
});

export const askAboutChore = onCall(
  { secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: "512MiB" },
  async (req) => {
    const caller = await getCaller(req);
    const instanceId = str(req.data?.instanceId, "instanceId", { max: 300 });
    // No message means "start the conversation" (someone tapped 🤖).
    const opener = req.data?.message === undefined || req.data?.message === null;
    const question = opener ? "" : str(req.data?.message, "Message", { max: 1000 });
    const voice = req.data?.voice === true;

    const famRef = db.doc(`families/${caller.familyId}`);
    const { instRef, inst } = await loadInstance(caller, instanceId);

    const [kidSnap, callerSnap, choreSnap, historySnap] = await Promise.all([
      famRef.collection("members").doc(inst.kidId).get(),
      famRef.collection("members").doc(caller.memberId).get(),
      famRef.collection("chores").doc(inst.choreId).get(),
      instRef.collection("messages").orderBy("at").limit(60).get(),
    ]);
    const kid = kidSnap.data() as Member | undefined;
    const callerName = (callerSnap.data() as Member | undefined)?.name ?? (caller.role === "parent" ? "A parent" : "The kid");
    // How a question is presented to Claude: parents are labeled; the kid's own questions aren't.
    const asked = (t: string, role?: string, name?: string) => (role === "parent" ? `[${name ?? "A parent"} (parent) asks:] ${t}` : t);
    const chore = choreSnap.data() as Chore | undefined;
    const history = historySnap.docs.map((d) => d.data() as ChatMessage);

    const contextKey = contextKeyFor(inst, chore);
    const lastOpenerIdx = history.findLastIndex((m) => m.kind === "opener");
    const lastOpener = lastOpenerIdx >= 0 ? history[lastOpenerIdx] : undefined;
    if (opener && lastOpener && lastOpener.contextKey === contextKey) {
      // Nothing changed: say the last opener again instead of asking Claude.
      return { reply: lastOpener.text, messageId: historySnap.docs[lastOpenerIdx].id, audio: voice ? await synthesize(lastOpener.text) : null };
    }
    const changedSinceLastTalk = opener && history.length > 0;

    if (!opener && history.filter((m) => m.role === "user").length >= MAX_QUESTIONS_PER_CHORE) {
      const text = caller.role === "kid"
        ? "We've talked about this chore a lot! The best next step is to ask Mom or Dad in person."
        : "This chore's conversation has reached its limit of 25 questions. It starts fresh with the next period's chore.";
      return { reply: text, messageId: null, audio: voice ? await synthesize(text) : null };
    }

    // Only ever load photos from this family's folder.
    const prefix = `families/${caller.familyId}/`;
    const photoPaths = [
      ...(inst.review?.photoPaths ?? []).map((p) => ({ p, who: "Photo the parent took when checking:" })),
      ...(inst.submission?.photoPath ? [{ p: inst.submission.photoPath, who: "Photo the kid took when saying it was done:" }] : []),
    ].filter(({ p }) => typeof p === "string" && p.startsWith(prefix)).slice(0, MAX_PHOTOS);
    const images = await Promise.all(photoPaths.map(async ({ p, who }) => ({ who, img: await loadImage(p) })));

    const context = [
      `Kid: ${kid?.name ?? "the kid"}${kid?.age ? `, age ${kid.age}` : ""}`,
      `Chore: ${inst.title}`,
      `What "done" means: ${chore?.description || inst.description || "(no description given)"}`,
      `Due: ${inst.dueDate}`,
      `Status: ${describeStatus(inst)}`,
      inst.submission?.note ? `Kid's note when submitting: "${inst.submission.note}"` : "",
      inst.review ? `Checked by: ${inst.review.byName}` : "",
      inst.review?.note ? `Parent's note: "${inst.review.note}"` : inst.status === "rejected" ? "Parent's note: (none - look at the photos)" : "",
      `Times submitted: ${inst.attempts}`,
    ].filter(Boolean).join("\n");

    const contextContent: Anthropic.Beta.BetaContentBlockParam[] = [
      { type: "text", text: `<chore_context>\n${context}\n</chore_context>` },
    ];
    for (const { who, img } of images) {
      if (!img) continue;
      contextContent.push({ type: "text", text: who }, img);
    }

    // Build alternating turns; consecutive same-role turns are merged.
    const messages: Anthropic.Beta.BetaMessageParam[] = [];
    const push = (role: "user" | "assistant", blocks: Anthropic.Beta.BetaContentBlockParam[]) => {
      const last = messages[messages.length - 1];
      if (last && last.role === role) (last.content as Anthropic.Beta.BetaContentBlockParam[]).push(...blocks);
      else messages.push({ role, content: [...blocks] });
    };
    const text = (t: string): Anthropic.Beta.BetaTextBlockParam => ({ type: "text", text: t });
    push("user", contextContent);
    for (const m of history) {
      if (m.kind === "opener") push("user", [text(OPENER_TURN)]);
      push(m.role, [text(m.role === "user" ? asked(m.text, m.byRole, m.byName) : m.text)]);
    }
    const voiceNote = voice ? "\n[Voice conversation: they're talking out loud and will hear your reply.]" : "";
    if (opener) {
      push("user", [text(OPENER_TURN + (changedSinceLastTalk ? "\n[This chore changed since you last talked. Check the status and notes above.]" : "") + voiceNote)]);
    } else {
      push("user", [text(asked(question, caller.role, callerName) + voiceNote)]);
    }

    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
    let reply: string;
    try {
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low" },
        system: SYSTEM_PROMPT,
        messages,
      });
      if (response.stop_reason === "refusal") {
        reply = "I can't help with that one. Please go ask Mom or Dad!";
      } else {
        reply = response.content
          .flatMap((b) => (b.type === "text" ? [b.text] : []))
          .join("\n")
          .trim() || "Hmm, I'm not sure. Try asking a grown-up!";
      }
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) {
        throw new HttpsError("resource-exhausted", "The helper is busy. Try again in a minute.");
      } else if (e instanceof Anthropic.AuthenticationError) {
        logger.error("Anthropic API key is invalid or missing");
        throw new HttpsError("failed-precondition", "The helper isn't set up yet. Ask a parent.");
      } else if (e instanceof Anthropic.APIError) {
        logger.error("Anthropic API error", { status: e.status, message: e.message });
        throw new HttpsError("unavailable", "The helper is taking a break. Try again soon.");
      }
      throw e;
    }

    const now = Date.now();
    const batch = db.batch();
    if (!opener) {
      batch.set(instRef.collection("messages").doc(), {
        role: "user",
        text: question,
        at: now,
        byMemberId: caller.memberId,
        byName: callerName,
        byRole: caller.role,
      } satisfies ChatMessage);
    }
    // An opener's id comes from the chore's state, so two simultaneous taps can't store two.
    const replyRef = opener
      ? instRef.collection("messages").doc(`opener_${createHash("sha256").update(contextKey).digest("hex").slice(0, 20)}`)
      : instRef.collection("messages").doc();
    const replyMsg: ChatMessage = { role: "assistant", text: reply, at: now + 1, ...(opener ? { kind: "opener" as const, contextKey } : {}) };
    if (opener) batch.create(replyRef, replyMsg);
    else batch.set(replyRef, replyMsg);
    try {
      await batch.commit();
    } catch (e) {
      if (!opener || (e as { code?: number }).code !== ALREADY_EXISTS) throw e;
      reply = ((await replyRef.get()).data() as ChatMessage).text; // the other tap won; use its opener
    }
    return { reply, messageId: replyRef.id, audio: voice ? await synthesize(reply) : null };
  },
);
