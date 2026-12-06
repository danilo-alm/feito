"use client";

import { Skeleton, SkeletonBlock } from "./skeleton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatDuration } from "../client/attachments";
import { IconPause, IconPlay } from "./icons";
import { useT } from "./language";

const BARS = 40;
// Desenhar a forma de onda exige decodificar o arquivo inteiro.
const MAX_WAVE_BYTES = 5 * 1024 * 1024;
const MAX_WAVE_MS = 15 * 60_000;

let playing: HTMLAudioElement | undefined;

async function readPeaks(blob: Blob) {
  // A taxa baixa basta para o desenho e reduz a memória da decodificação.
  const context = new OfflineAudioContext(1, 1, 8000);
  const samples = (await context.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
  const size = Math.max(1, Math.floor(samples.length / BARS));
  const peaks = Array.from({ length: BARS }, (_, bar) => {
    let peak = 0;
    for (let index = bar * size; index < Math.min(samples.length, (bar + 1) * size); index += 1) {
      peak = Math.max(peak, Math.abs(samples[index]));
    }
    return peak;
  });
  const loudest = Math.max(...peaks);
  return loudest ? peaks.map((peak) => peak / loudest) : null;
}

/**
 * Player com forma de onda. `onNeedContent` pede o arquivo quando ele ainda não foi aberto; a reprodução
 * começa assim que `content` chegar. Tocar um áudio pausa o anterior.
 */
export function AudioPlayer({ content, durationMs, label, loading, onNeedContent }: {
  content?: { blob: Blob; url: string };
  durationMs: number | null;
  label: string;
  loading?: boolean;
  onNeedContent?: () => void;
}) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const played = useRef<HTMLDivElement>(null);
  const wanted = useRef(false);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState(0);
  const [measured, setMeasured] = useState<number | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  // Gravações do navegador podem não declarar a duração no arquivo.
  const duration = durationMs || measured;

  const play = () => {
    const node = audio.current;
    if (!node) return;
    if (playing !== node) playing?.pause();
    playing = node;
    node.play().catch(() => setActive(false));
  };

  useEffect(() => {
    if (!content) return;
    if (wanted.current) {
      wanted.current = false;
      play();
    }
    if (content.blob.size > MAX_WAVE_BYTES || (durationMs ?? 0) > MAX_WAVE_MS) return;
    let current = true;
    readPeaks(content.blob).then((next) => { if (current) setPeaks(next); }, () => { /* A linha simples continua valendo. */ });
    return () => { current = false; };
  }, [content, durationMs]);

  useEffect(() => () => { if (playing === audio.current) playing = undefined; }, []);

  const toggle = () => {
    if (active) {
      audio.current?.pause();
    } else if (content) {
      play();
    } else {
      wanted.current = true;
      onNeedContent?.();
    }
  };

  // `timeupdate` chega poucas vezes por segundo; o destaque lê a posição do áudio a cada quadro.
  useLayoutEffect(() => {
    const paint = () => {
      const fraction = duration ? Math.min(1, (audio.current?.currentTime ?? 0) * 1000 / duration) : 0;
      if (played.current) played.current.style.clipPath = `inset(0 ${(1 - fraction) * 100}% 0 0)`;
    };
    paint();
    if (!active) return;
    let frame = requestAnimationFrame(function tick() {
      paint();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, duration, position]);

  const bars = Array.from({ length: BARS }, (_, index) => (
    <i key={index} style={{ height: peaks ? `${Math.max(10, peaks[index] * 100)}%` : undefined }} />
  ));

  return (
    <div className="at-player">
      <audio ref={audio} src={content?.url} preload="metadata" hidden
        onPlay={() => setActive(true)} onPause={() => setActive(false)}
        onEnded={() => { setActive(false); setPosition(0); if (audio.current) audio.current.currentTime = 0; }}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(event) => {
          const { duration: seconds } = event.currentTarget;
          if (Number.isFinite(seconds)) setMeasured(seconds * 1000);
        }} />
      <button type="button" className="at-play" aria-busy={loading || undefined}
        aria-label={active ? t("Pausar {0}", [label]) : t("Ouvir {0}", [label])} onClick={toggle}>
        {active ? <IconPause /> : <IconPlay />}
      </button>
      <div className="at-wave" aria-busy={loading || undefined}>
        {loading && <Skeleton className="sk-wave"><SkeletonBlock width="100%" height={18} /></Skeleton>}
        <div className="at-bars" aria-hidden="true">{bars}</div>
        <div ref={played} className="at-bars played" aria-hidden="true">{bars}</div>
        <input type="range" min={0} max={Math.round(duration ?? 0)} step={1000} value={Math.min(Math.round(position), Math.round(duration ?? 0))}
          disabled={!content || !duration} aria-label={t("Posição em {0}", [label])} aria-valuetext={formatDuration(position)}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (audio.current) audio.current.currentTime = next / 1000;
            setPosition(next);
          }} />
      </div>
      <span className="at-time">{formatDuration(active || position ? position : duration ?? 0)}</span>
    </div>
  );
}
