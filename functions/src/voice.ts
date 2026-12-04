// Natural-sounding speech for the Chore Helper, via Google Cloud Text-to-Speech.
// Kids and parents get the same voice, so a parent replaying a message hears
// exactly what their kid heard. Returns null on any failure; the app then falls
// back to the tablet's built-in voice.

import { TextToSpeechClient } from "@google-cloud/text-to-speech";
import { logger } from "firebase-functions";

// Tried in order. The first is a warm, natural voice; the second is a widely
// available fallback in case the first isn't offered.
const VOICES = ["en-US-Chirp3-HD-Leda", "en-US-Neural2-F"];
const MAX_CHARS = 2000;
// Never hold up the helper's reply for long: past this, the app uses the device voice.
const TIMEOUT_MS = 12_000;

let client: TextToSpeechClient | null = null;

export async function synthesize(text: string): Promise<string | null> {
  if (process.env.FUNCTIONS_EMULATOR === "true") return null; // no Google credentials locally
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      logger.warn("text-to-speech timed out");
      resolve(null);
    }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([synthesizeNow(text), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeNow(text: string): Promise<string | null> {
  const input = text.replace(/[*_#`]/g, "").slice(0, MAX_CHARS).trim();
  if (!input) return null;
  client ??= new TextToSpeechClient();
  for (const name of VOICES) {
    try {
      const [res] = await client.synthesizeSpeech({
        input: { text: input },
        voice: { languageCode: "en-US", name },
        audioConfig: { audioEncoding: "MP3" },
      });
      if (res.audioContent) return Buffer.from(res.audioContent as Uint8Array).toString("base64");
    } catch (e) {
      logger.warn("text-to-speech failed", { voice: name, error: String(e) });
    }
  }
  return null;
}
