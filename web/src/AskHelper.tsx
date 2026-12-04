import { useEffect, useRef, useState } from "react";
import type { ChoreInstance } from "../../shared/types";
import { ErrorText, ModalFooter } from "./components";
import { useFamily, useMessages } from "./data";
import { api, errorMessage } from "./firebase";
import { playVoice, speechInputSupported, stopSpeaking, useDictation } from "./lib/speech";

const READ_ALOUD_KEY = "chores.readAloud";

// One opener request per chore at a time, even if the sheet mounts twice.
const openersInFlight = new Map<string, ReturnType<typeof api.askAboutChore>>();
function requestOpener(instanceId: string, voice: boolean) {
  let p = openersInFlight.get(instanceId);
  if (!p) {
    p = api.askAboutChore({ instanceId, voice }).finally(() => openersInFlight.delete(instanceId));
    openersInFlight.set(instanceId, p);
  }
  return p;
}

/**
 * The Chore Helper chat for one chore.
 * - Anyone who can see the chore (the kid, or a parent) can type, or tap 🎤 for a
 *   hands-free voice conversation: the helper speaks, then listens, until they
 *   stop talking or tap ⏹. Each question shows who asked it.
 * - Parents can also have the helper start the conversation and replay any
 *   answer in the same voice their kid hears.
 * autoStart: "talk" (kid tapped 🤖: helper speaks first, then listens) or
 * "listen" (parent tapped 🤖: helper speaks first).
 */
export default function AskHelper({ inst, autoStart }: { inst: ChoreInstance; autoStart?: "talk" | "listen" }) {
  const { me, memberById } = useFamily();
  const isKid = me.role === "kid";
  const kidName = memberById(inst.kidId)?.name ?? "your kid";
  const askerLabel = (m: { byMemberId?: string; byName?: string }) =>
    m.byMemberId === me.id ? "You" : m.byName ?? memberById(m.byMemberId ?? "")?.name ?? kidName;
  const messages = useMessages(inst.id);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<{ question: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readAloud, setReadAloud] = useState(() => localStorage.getItem(READ_ALOUD_KEY) !== "off");
  const [talking, setTalkingState] = useState(false);
  const talkingRef = useRef(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const mountGen = useRef(0); // bumps on each mount, so a reply for an earlier mount is ignored

  const setTalking = (on: boolean) => {
    talkingRef.current = on;
    setTalkingState(on);
  };

  const play = async (id: string | null, msgText: string, audio?: string | null) => {
    setPlayingId(id ?? "latest");
    try {
      if (audio === undefined && id) {
        setLoadingVoiceId(id);
        audio = await api.speakMessage({ instanceId: inst.id, messageId: id }).then((r) => r.audio).catch(() => null);
        setLoadingVoiceId(null);
      }
      if (mounted.current) await playVoice(audio ?? null, msgText);
    } finally {
      if (mounted.current) setPlayingId(null);
    }
  };

  // Called with the helper's reply: speak it if wanted, then keep listening in a voice conversation.
  const handleReply = async (r: { reply: string; messageId: string | null; audio: string | null }, speakIt: boolean) => {
    if (speakIt && mounted.current) await play(r.messageId, r.reply, r.audio);
    if (talkingRef.current && mounted.current) dictation.start();
  };

  const ask = async (question: string | null) => {
    if (pending) return;
    // Openers a parent asks for are always spoken (they tapped to hear them); otherwise follow the 🔊 setting.
    const speakIt = talkingRef.current || readAloud || (!question && !isKid);
    const gen = mountGen.current;
    setError(null);
    setPending({ question });
    setText("");
    try {
      const r = question
        ? await api.askAboutChore({ instanceId: inst.id, message: question, voice: speakIt })
        : await requestOpener(inst.id, speakIt);
      if (!mounted.current || gen !== mountGen.current) return;
      setPending(null);
      await handleReply(r, speakIt);
    } catch (e) {
      setError(errorMessage(e));
      if (question) setText(question);
      setTalking(false);
      setPending(null);
    }
  };

  const dictation = useDictation(
    (spoken) => ask(spoken),
    () => setTalking(false), // heard nothing: end the voice conversation
  );

  const startTalking = () => {
    stopSpeaking();
    setTalking(true);
    if (messages && messages.length === 0 && !pending) ask(null);
    else dictation.start();
  };
  const stopTalking = () => {
    setTalking(false);
    dictation.stop();
    stopSpeaking();
  };

  useEffect(() => {
    mounted.current = true;
    mountGen.current++;
    if (autoStart === "talk" && speechInputSupported) setTalking(true);
    if (autoStart) ask(null);
    return () => {
      mounted.current = false;
      talkingRef.current = false;
      stopSpeaking();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Only follow the conversation once there is one; don't yank the sheet down on open.
    if (pending || (messages && messages.length > 0)) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages?.length, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = dictation.listening
    ? "Listening… go ahead and talk"
    : pending
      ? "Thinking…"
      : playingId
        ? "Talking…"
        : null;

  const suggestions = isKid
    ? inst.status === "rejected"
      ? ["Why wasn't my chore accepted?", "What do I need to do to fix it?"]
      : ["What do I need to do for this chore?", "How do I know when it's done?"]
    : inst.status === "rejected"
      ? [`What will you tell ${kidName} to fix?`, "What do you see in the photos?"]
      : [`How would you explain this chore to ${kidName}?`, "How could I make the description clearer?"];

  return (
    <div className="helper">
      <div className="helper-head">
        <span className={`robot ${playingId ? "speaking" : ""}`}>🤖</span>
        <div>
          <b>Chore Helper</b>
          <div className="small muted">{status ?? (isKid ? "Tap 🎤 to talk with me, or type" : `Ask me anything, or hear what ${kidName} hears`)}</div>
        </div>
        <button
          className={`icon-btn ${readAloud ? "on" : ""}`}
          title={readAloud ? "Reading answers out loud" : "Answers are not read out loud"}
          onClick={() => {
            const next = !readAloud;
            setReadAloud(next);
            localStorage.setItem(READ_ALOUD_KEY, next ? "on" : "off");
            if (!next) stopSpeaking();
          }}
        >
          {readAloud ? "🔊" : "🔈"}
        </button>
      </div>

      {!isKid && (
        <button className="btn secondary" disabled={!!pending || !!playingId} onClick={() => ask(null)}>
          🤖 Hear what {kidName} hears about this chore
        </button>
      )}

      <div className="chat">
        {messages?.length === 0 && !pending && (
          <div className="suggestions">
            {suggestions.map((s) => (
              <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>
            ))}
          </div>
        )}
        {messages?.length === 0 && !pending && !isKid && <p className="muted small">{kidName} hasn't talked with the helper about this chore yet.</p>}
        {messages?.map((m) => (
          <div key={m.id} className={`bubble ${m.role} ${m.byRole === "parent" ? "from-parent" : ""} ${playingId === m.id ? "playing" : ""}`}>
            {m.role === "user" && <span className="asker">{askerLabel(m)}</span>}
            {m.text}
            {m.role === "assistant" && (
              <button
                className="speak-btn"
                onClick={() => (playingId === m.id ? stopSpeaking() : play(m.id, m.text))}
                aria-label={playingId === m.id ? "Stop" : "Play out loud"}
                disabled={loadingVoiceId === m.id}
              >
                {loadingVoiceId === m.id ? "⏳" : playingId === m.id ? "⏹" : "🔊"}
              </button>
            )}
          </div>
        ))}
        {pending && (
          <>
            {pending.question && <div className={`bubble user ${isKid ? "" : "from-parent"}`}><span className="asker">You</span>{pending.question}</div>}
            <div className="bubble assistant thinking"><span /><span /><span /></div>
          </>
        )}
        <div ref={endRef} />
      </div>

      {/* The ask box stays at the bottom of the screen, wherever the sheet is scrolled. */}
      <ModalFooter>
        <ErrorText error={error ?? dictation.error} />

        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) ask(text.trim());
          }}
        >
          {speechInputSupported && (
            <button
              type="button"
              className={`mic ${talking ? "listening" : ""}`}
              onClick={talking ? stopTalking : startTalking}
              aria-label={talking ? "Stop talking" : "Talk with the helper"}
            >
              {talking ? "⏹" : "🎤"}
            </button>
          )}
          <input
            value={dictation.listening ? dictation.interim : text}
            onChange={(e) => setText(e.target.value)}
            placeholder={dictation.listening ? "Listening…" : "Type a question…"}
            disabled={talking || !!pending}
            maxLength={1000}
          />
          <button className="btn" disabled={!text.trim() || !!pending || talking}>Send</button>
        </form>
      </ModalFooter>
    </div>
  );
}
