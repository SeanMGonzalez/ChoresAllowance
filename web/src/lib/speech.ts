// Voice in (Web Speech API speech recognition, built into Chrome on Android) and
// voice out: the helper's natural voice (MP3 from the server), falling back to
// the device's built-in voice (speechSynthesis) if that isn't available.

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type Ctor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): Ctor | undefined {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const speechInputSupported = typeof window !== "undefined" && !!getRecognitionCtor();
export const speechOutputSupported = typeof window !== "undefined" && "speechSynthesis" in window;

/** onFinal gets what was said; onSilence runs if the mic stopped without hearing anything. */
export function useDictation(onFinal: (text: string) => void, onSilence?: () => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const finalRef = useRef("");
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const onSilenceRef = useRef(onSilence);
  onSilenceRef.current = onSilence;

  const stop = useCallback(() => recRef.current?.stop(), []);

  const start = useCallback(() => {
    const C = getRecognitionCtor();
    if (!C) return;
    stopSpeaking();
    setError(null);
    finalRef.current = "";
    setInterim("");
    const rec = new C();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript;
        else interimText += r[0].transcript;
      }
      setInterim(finalRef.current + interimText);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed") setError("Microphone permission is off. Ask a grown-up to turn it on.");
      else if (e.error !== "no-speech" && e.error !== "aborted") setError("I couldn't hear that. Try again!");
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
      const text = finalRef.current.trim();
      if (text) onFinalRef.current(text);
      else onSilenceRef.current?.();
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  }, []);

  useEffect(() => () => recRef.current?.abort(), []);
  return { listening, interim, error, start, stop };
}

let currentAudio: HTMLAudioElement | null = null;
let finishCurrent: (() => void) | null = null;

/**
 * Plays the helper's voice (base64 MP3 from the server) or, if there is none,
 * reads the text with the device's voice. Resolves when it finishes or is stopped.
 */
export function playVoice(audio: string | null | undefined, text: string): Promise<void> {
  stopSpeaking();
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (finishCurrent === finish) finishCurrent = null;
      resolve();
    };
    finishCurrent = finish;
    if (audio) {
      const el = new Audio(`data:audio/mpeg;base64,${audio}`);
      currentAudio = el;
      el.onended = finish;
      el.onerror = () => {
        currentAudio = null;
        speakFallback(text, finish);
      };
      el.play().catch(() => speakFallback(text, finish));
    } else {
      speakFallback(text, finish);
    }
  });
}

function speakFallback(text: string, onDone: () => void) {
  if (!speechOutputSupported) return onDone();
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, ""));
  u.lang = navigator.language || "en-US";
  u.rate = 0.95;
  u.onend = onDone;
  u.onerror = onDone;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio = null;
  }
  if (speechOutputSupported) window.speechSynthesis.cancel();
  finishCurrent?.();
}
