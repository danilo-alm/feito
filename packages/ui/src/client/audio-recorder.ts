"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const MICROPHONE_KEY = "feito:microphone";
const TICK_MS = 80;
// Voz fica clara nesta taxa, e uma hora de gravação ocupa perto de 30 MB.
const BITS_PER_SECOND = 64_000;

export type RecorderFailure = "blocked" | "missing" | "busy" | "unsupported";
export type RecorderPhase = "starting" | "ready" | "recording" | "paused" | "review" | RecorderFailure;
export type Recording = { blob: Blob; url: string; durationMs: number; extension: string };

/** AAC toca em todos os navegadores; Opus em WebM cobre os que não gravam AAC. */
const formats = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const extensions: Record<string, string> = { "audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg" };

export function recorderFailure(error: unknown): RecorderFailure {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  return "unsupported";
}

function savedMicrophone() {
  try { return localStorage.getItem(MICROPHONE_KEY) ?? ""; } catch { return ""; }
}

function saveMicrophone(id: string) {
  try {
    if (id) localStorage.setItem(MICROPHONE_KEY, id);
    else localStorage.removeItem(MICROPHONE_KEY);
  } catch { /* A escolha vale até fechar o gravador. */ }
}

const supported = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

async function openMicrophone(id: string) {
  const open = (deviceId?: string) => navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId && { deviceId: { exact: deviceId } }) },
  });
  if (!id) return { stream: await open(), id };
  try {
    return { stream: await open(id), id };
  } catch (error) {
    // O microfone salvo foi desconectado: usa o padrão sem esquecer a escolha.
    if (recorderFailure(error) !== "missing") throw error;
    return { stream: await open(), id: "" };
  }
}

/** Grava áudio do microfone escolhido. O microfone fica aberto só enquanto há teste de nível ou gravação. */
export function useAudioRecorder(maxBytes: number) {
  const [phase, setPhase] = useState<RecorderPhase>("starting");
  const [choice, setChoice] = useState(savedMicrophone);
  const [deviceId, setDeviceId] = useState(choice);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [defaultDeviceName, setDefaultDeviceName] = useState("");
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [recording, setRecording] = useState<Recording>();
  const [attempt, setAttempt] = useState(0);
  const stream = useRef<MediaStream>(undefined);
  const recorder = useRef<MediaRecorder>(undefined);
  const discarded = useRef(false);
  const meter = useRef<() => number>(undefined);
  const clock = useRef({ total: 0, since: 0 });

  const time = () => clock.current.total + (clock.current.since ? performance.now() - clock.current.since : 0);
  const holdClock = () => { clock.current = { total: time(), since: 0 }; };

  useEffect(() => {
    if (!supported()) {
      setPhase("unsupported");
      return;
    }
    let active = true;
    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let opened: MediaStream | undefined;
    setPhase("starting");
    setLevel(0);

    const list = async () => {
      const found = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (!active) return;
      const inputs = found.filter(({ kind, deviceId: id }) => kind === "audioinput" && id && id !== "communications");
      const defaultInput = inputs.find(({ deviceId: id }) => id === "default");
      // Chromium prefixes its default alias with a localized label. Other browsers list the default input first.
      setDefaultDeviceName((defaultInput ? defaultInput.label.replace(/^.*? - /, "") : inputs[0]?.label ?? "").trim());
      setDevices(inputs.filter(({ deviceId: id }) => id !== "default").map(({ deviceId: id, label }) => ({ id, label })));
    };

    void openMicrophone(choice).then(async (microphone) => {
      opened = microphone.stream;
      if (!active) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = opened;
      setDeviceId(microphone.id);
      setPhase("ready");
      void list();
      try {
        context = new AudioContext();
        void context.resume();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(opened).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const measure = () => {
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          // Raiz do volume: a voz baixa também move as barras.
          return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length) * 2.5));
        };
        meter.current = measure;
        timer = setInterval(() => {
          if (!recorder.current) setLevel(measure());
          else if (recorder.current.state === "recording") setElapsed(time());
        }, TICK_MS);
      } catch { /* Sem o medidor, a gravação continua funcionando. */ }
    }).catch((error: unknown) => {
      if (active) setPhase(recorderFailure(error));
    });

    navigator.mediaDevices.addEventListener?.("devicechange", list);
    return () => {
      active = false;
      clearInterval(timer);
      meter.current = undefined;
      navigator.mediaDevices.removeEventListener?.("devicechange", list);
      if (recorder.current && recorder.current.state !== "inactive") {
        discarded.current = true;
        recorder.current.stop();
      }
      recorder.current = undefined;
      opened?.getTracks().forEach((track) => track.stop());
      void context?.close().catch(() => undefined);
    };
  }, [choice, attempt]);

  useEffect(() => () => { if (recording) URL.revokeObjectURL(recording.url); }, [recording]);

  const start = () => {
    if (!stream.current) return;
    const mimeType = formats.find((format) => MediaRecorder.isTypeSupported(format));
    const chunks: Blob[] = [];
    let size = 0;
    let next: MediaRecorder;
    try {
      next = new MediaRecorder(stream.current, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
    } catch {
      setPhase("unsupported");
      return;
    }
    discarded.current = false;
    next.ondataavailable = ({ data }) => {
      if (data.size) chunks.push(data);
      size += data.size;
      // Para antes do limite, com folga para o último trecho e o fim do arquivo.
      if (size > maxBytes * 0.97 && next.state !== "inactive") next.stop();
    };
    // Também termina aqui quando o microfone é desconectado.
    next.onstop = () => {
      holdClock();
      next.stream.getTracks().forEach((track) => track.stop());
      if (discarded.current) return;
      const type = (next.mimeType || mimeType || "audio/webm").split(";")[0];
      const blob = new Blob(chunks, { type });
      if (!blob.size) {
        setPhase("busy");
        return;
      }
      setRecording({ blob, url: URL.createObjectURL(blob), durationMs: Math.round(clock.current.total), extension: extensions[type] ?? "webm" });
      setPhase("review");
    };
    recorder.current = next;
    clock.current = { total: 0, since: performance.now() };
    setElapsed(0);
    next.start(1000);
    setPhase("recording");
  };

  return {
    phase, devices, deviceId, defaultDeviceName, level, elapsed, recording, start,
    /** Volume neste instante, de 0 a 1, para desenhar a onda a cada quadro. */
    readLevel: useCallback(() => meter.current?.() ?? 0, []),
    selectDevice: (id: string) => { saveMicrophone(id); setChoice(id); setDeviceId(id); setAttempt((value) => value + 1); },
    pause: () => {
      if (recorder.current?.state !== "recording") return;
      recorder.current.pause();
      holdClock();
      setElapsed(clock.current.total);
      setPhase("paused");
    },
    resume: () => {
      if (recorder.current?.state !== "paused") return;
      recorder.current.resume();
      clock.current.since = performance.now();
      setPhase("recording");
    },
    stop: () => { if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop(); },
    /** Abre o microfone de novo, para outra gravação ou depois de uma falha. */
    restart: useCallback(() => { setRecording(undefined); setElapsed(0); setAttempt((value) => value + 1); }, []),
  };
}
