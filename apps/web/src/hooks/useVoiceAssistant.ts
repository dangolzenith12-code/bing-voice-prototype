import type { PreferredLang } from '@bing/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export type MicVisualState = 'idle' | 'listening' | 'speaking' | 'processing';

export const LANG_LOCALES: Record<PreferredLang, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  kn: 'kn-IN',
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useVoiceAssistant(options: {
  lang: PreferredLang;
  onFinalTranscript: (transcript: string) => Promise<void> | void;
}) {
  const { lang, onFinalTranscript } = options;
  const [micState, setMicState] = useState<MicVisualState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsMuted, setTtsMuted] = useState(false);

  const recognitionSupported = Boolean(getSpeechRecognitionCtor());
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onFinalTranscript);
  const spkSeqRef = useRef(0);
  const spkTimerRef = useRef<number | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const langRef = useRef<PreferredLang>(lang);

  onTranscriptRef.current = onFinalTranscript;
  langRef.current = lang;

  const clearSpeakTimer = useCallback(() => {
    if (spkTimerRef.current !== null) {
      window.clearTimeout(spkTimerRef.current);
      spkTimerRef.current = null;
    }
  }, []);

  const stopSpeech = useCallback(() => {
    spkSeqRef.current += 1;
    clearSpeakTimer();
    activeUtteranceRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel exceptions
      }
    }
    setMicState((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, [clearSpeakTimer]);

  const abortRecognition = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore abort exceptions
      }
    }
    setInterimTranscript('');
    setMicState((prev) => (prev === 'listening' ? 'idle' : prev));
  }, []);

  useEffect(() => {
    abortRecognition();
    stopSpeech();
  }, [lang, abortRecognition, stopSpeech]);

  useEffect(() => {
    return () => {
      abortRecognition();
      stopSpeech();
    };
  }, [abortRecognition, stopSpeech]);

  const speak = useCallback(
    (text: string, replyLang?: PreferredLang) => {
      stopSpeech();
      if (
        ttsMuted ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        return;
      }

      const seq = ++spkSeqRef.current;
      const targetLang = replyLang ?? langRef.current;
      const targetLocale = LANG_LOCALES[targetLang];
      const utterance = new SpeechSynthesisUtterance(text);
      activeUtteranceRef.current = utterance;

      const voices = window.speechSynthesis.getVoices?.() ?? [];
      const matchedVoice =
        voices.find((v) => v.lang.replace('_', '-') === targetLocale) ??
        voices.find((v) => v.lang.slice(0, 2) === targetLang);
      if (matchedVoice) {
        utterance.voice = matchedVoice;
        utterance.lang = matchedVoice.lang;
      } else {
        utterance.lang = targetLocale;
      }
      utterance.rate = 0.96;

      const finish = () => {
        if (seq !== spkSeqRef.current) return;
        spkSeqRef.current += 1;
        clearSpeakTimer();
        activeUtteranceRef.current = null;
        setMicState((prev) => (prev === 'speaking' ? 'idle' : prev));
      };

      utterance.onstart = () => {
        if (seq === spkSeqRef.current && activeUtteranceRef.current === utterance) {
          setMicState('speaking');
        }
      };
      utterance.onend = finish;
      utterance.onerror = finish;

      spkTimerRef.current = window.setTimeout(() => {
        if (seq !== spkSeqRef.current) return;
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
        finish();
      }, Math.min(15000, Math.max(4000, text.length * 120)));

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
      }
    },
    [clearSpeakTimer, stopSpeech, ttsMuted],
  );

  const startListening = useCallback(() => {
    setVoiceError(null);
    stopSpeech();

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'Browser speech recognition is not supported here. Use the text input or sample chips below.',
      );
      setMicState('idle');
      return;
    }

    abortRecognition();

    const rec = new Ctor();
    rec.lang = LANG_LOCALES[langRef.current];
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    recRef.current = rec;

    let handled = false;
    let finalText = '';

    rec.onstart = () => {
      if (recRef.current !== rec) return;
      setMicState('listening');
    };

    rec.onresult = (event) => {
      if (recRef.current !== rec) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res?.[0]) continue;
        if (res.isFinal) {
          finalText += ` ${res[0].transcript}`;
        } else {
          interim += res[0].transcript;
        }
      }
      setInterimTranscript(interim.trim() || finalText.trim());

      const finalTrimmed = finalText.trim();
      if (finalTrimmed && !handled) {
        handled = true;
        setInterimTranscript('');
        setMicState('processing');
        Promise.resolve(onTranscriptRef.current(finalTrimmed)).finally(() => {
          setMicState((prev) => (prev === 'processing' ? 'idle' : prev));
        });
      }
    };

    rec.onerror = (event) => {
      if (recRef.current !== rec) return;
      const err = event.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setVoiceError('Microphone permission blocked. Allow mic access in browser settings or use text input.');
      } else if (err === 'audio-capture') {
        setVoiceError('No working microphone detected. Check your mic or use text input.');
      } else if (err === 'language-not-supported') {
        setVoiceError(
          `Speech recognition for ${LANG_LOCALES[langRef.current]} is unavailable on this browser; type below instead.`,
        );
      } else if (err === 'no-speech') {
        setVoiceError('Did not hear speech. Tap the mic and try again, or type below.');
      } else if (err !== 'aborted') {
        setVoiceError(`Voice recognition error (${err}). You can type below instead.`);
      }
      setMicState('idle');
    };

    rec.onend = () => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      setInterimTranscript('');
      setMicState((prev) => (prev === 'listening' ? 'idle' : prev));
    };

    try {
      rec.start();
    } catch {
      recRef.current = null;
      setMicState('idle');
      setVoiceError('Could not start microphone recognition. Use text input below.');
    }
  }, [abortRecognition, stopSpeech]);

  const toggleMic = useCallback(() => {
    if (micState === 'speaking') {
      stopSpeech();
      return;
    }
    if (micState === 'listening') {
      try {
        recRef.current?.stop();
      } catch {
        abortRecognition();
      }
      return;
    }
    if (micState === 'idle') {
      startListening();
    }
  }, [abortRecognition, micState, startListening, stopSpeech]);

  return {
    micState,
    recognitionSupported,
    interimTranscript,
    voiceError,
    setVoiceError,
    ttsMuted,
    setTtsMuted,
    toggleMic,
    speak,
    stopSpeech,
  };
}
