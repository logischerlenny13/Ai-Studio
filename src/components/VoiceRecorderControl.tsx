import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Radio, Square } from 'lucide-react';
import { transcribeAudioRelay } from '../lib/api';
import type { AuditLogEntry, ProviderId } from '../shared/types';

interface VoiceRecorderControlProps {
  disabled: boolean;
  preferredProvider?: ProviderId;
  hasStudioProvider: boolean;
  onTranscriptReady: (text: string, meta?: { engine: string; latencyMs?: number }) => void;
  onAuditUpdate: (logs: AuditLogEntry[]) => void;
  onError: (message: string) => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string };
    }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
};

export function VoiceRecorderControl({
  disabled,
  preferredProvider,
  hasStudioProvider,
  onTranscriptReady,
  onAuditUpdate,
  onError,
}: VoiceRecorderControlProps) {
  const [studioRecording, setStudioRecording] = useState(false);
  const [studioProcessing, setStudioProcessing] = useState(false);
  const [liveDictating, setLiveDictating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [language, setLanguage] = useState<'de-DE' | 'en-US'>('de-DE');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const speechWin = typeof window !== 'undefined' ? (window as SpeechWindow) : null;
  const browserSpeechSupported = Boolean(
    speechWin && (speechWin.SpeechRecognition || speechWin.webkitSpeechRecognition)
  );

  const cleanupAudioVisuals = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupAudioVisuals();
      recognitionRef.current?.stop();
    };
  }, []);

  const drawWaveform = (analyser: AnalyserNode) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      rafRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const barCount = 18;
      const step = Math.floor(bufferLength / barCount);
      const barWidth = 3;
      const gap = 3;
      const totalWidth = barCount * (barWidth + gap) - gap;
      const startX = (canvas.width - totalWidth) / 2;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i * step] ?? 0;
        const height = Math.max(3, (val / 255) * (canvas.height - 4));
        const x = startX + i * (barWidth + gap);
        const y = (canvas.height - height) / 2;
        ctx.fillStyle = '#6366F1';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, height, 1.5);
        ctx.fill();
      }
    };
    render();
  };

  const startStudioRecording = async () => {
    if (disabled || studioProcessing) return;
    if (liveDictating) {
      stopLiveDictation();
    }
    if (!hasStudioProvider) {
      onError(
        'Für die KI-Studio-Spracherkennung bitte zuerst Gemini, OpenAI oder Groq freischalten — oder nutze das Live-Browser-Diktat.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupAudioVisuals();
        setStudioRecording(false);
        setElapsedSeconds(0);

        if (blob.size < 400) {
          onError('Aufnahme war zu kurz. Bitte mindestens eine Sekunde sprechen.');
          return;
        }

        setStudioProcessing(true);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Audio konnte nicht gelesen werden.'));
            reader.readAsDataURL(blob);
          });

          const result = await transcribeAudioRelay({
            audioDataUrl: dataUrl,
            preferredProvider,
            language: language.slice(0, 2),
          });

          onAuditUpdate(result.auditLogs);
          if (result.transcript) {
            onTranscriptReady(result.transcript, {
              engine: `${result.providerName} · ${result.model}`,
              latencyMs: result.latencyMs,
            });
          } else {
            onError('Keine Sprache in der Aufnahme erkannt.');
          }
        } catch (err) {
          onError(err instanceof Error ? err.message : 'KI-Transkription fehlgeschlagen.');
        } finally {
          setStudioProcessing(false);
        }
      };

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);

      mediaRecorderRef.current = recorder;
      recorder.start();
      setStudioRecording(true);
      setElapsedSeconds(0);

      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);

      requestAnimationFrame(() => drawWaveform(analyser));
    } catch {
      cleanupAudioVisuals();
      onError('Mikrofonzugriff wurde verweigert oder kein Mikrofon gefunden.');
    }
  };

  const stopStudioRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const startLiveDictation = () => {
    if (disabled || !speechWin) return;
    if (studioRecording) stopStudioRecording();

    const SpeechCtor = speechWin.SpeechRecognition || speechWin.webkitSpeechRecognition;
    if (!SpeechCtor) {
      onError('Dein Browser unterstützt kein direktes Live-Diktat. Nutze stattdessen die KI-Studio-Aufnahme.');
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalChunk += event.results[i][0].transcript;
          }
        }
        if (finalChunk.trim()) {
          onTranscriptReady(finalChunk.trim(), { engine: `Live-Diktat (${language})` });
        }
      };

      recognition.onerror = (event) => {
        setLiveDictating(false);
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          onError(`Live-Diktat Fehler: ${event.error}`);
        }
      };

      recognition.onend = () => {
        setLiveDictating(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setLiveDictating(true);
    } catch {
      setLiveDictating(false);
      onError('Live-Diktat konnte nicht gestartet werden.');
    }
  };

  const stopLiveDictation = () => {
    recognitionRef.current?.stop();
    setLiveDictating(false);
  };

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <button
        type="button"
        disabled={disabled || studioRecording || liveDictating}
        onClick={() => setLanguage((prev) => (prev === 'de-DE' ? 'en-US' : 'de-DE'))}
        title="Sprache für Spracherkennung wechseln"
        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
      >
        {language === 'de-DE' ? 'DE' : 'EN'}
      </button>

      {studioRecording ? (
        <div className="flex items-center gap-2.5 h-9 px-3 rounded-lg border border-indigo-500/40 bg-indigo-500/10">
          <canvas ref={canvasRef} width={110} height={22} className="block" />
          <span className="font-mono text-xs tabular-nums text-indigo-600 dark:text-indigo-300">
            {formatDuration(elapsedSeconds)}
          </span>
          <button
            type="button"
            onClick={stopStudioRecording}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Transkribieren</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || studioProcessing}
          onClick={startStudioRecording}
          title={
            hasStudioProvider
              ? 'Hochpräzise KI-Spracherkennung über Server-Relay (Gemini 3.5 Transcribe / Whisper)'
              : 'Bitte Gemini, OpenAI oder Groq aktivieren für Studio-KI-Transkription'
          }
          className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
        >
          {studioProcessing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
              <span>Erkenne Sprache…</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5 text-indigo-500" />
              <span>KI-Sprache</span>
            </>
          )}
        </button>
      )}

      {browserSpeechSupported && (
        <button
          type="button"
          disabled={disabled || studioRecording || studioProcessing}
          onClick={liveDictating ? stopLiveDictation : startLiveDictation}
          title="Echtzeit Live-Diktat direkt im Browser"
          className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            liveDictating
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
              : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
          } disabled:opacity-45`}
        >
          {liveDictating ? (
            <>
              <MicOff className="w-3.5 h-3.5" />
              <span>Diktat stoppen</span>
            </>
          ) : (
            <>
              <Radio className="w-3.5 h-3.5" />
              <span>Live-Diktat</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
