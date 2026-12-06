"use client";

import { getAmbience } from "./ambience";

// Reações do ambiente às tarefas: o mascote olha quando uma tarefa é criada e comemora quando uma é concluída,
// e os sons suaves tocam junto. Nada disso sai do aparelho.
export type AmbienceReaction = "create" | "complete";
const EVENT = "feito:ambience-reaction";

export function reactToTask(reaction: AmbienceReaction) {
  if (typeof window === "undefined") return;
  if (getAmbience().sounds) playTaskSound(reaction);
  window.dispatchEvent(new CustomEvent<AmbienceReaction>(EVENT, { detail: reaction }));
}

export function playTaskSound(reaction: AmbienceReaction) {
  playSoftTone(reaction === "complete" ? [659.25, 987.77] : [523.25]);
}

export function onTaskReaction(listener: (reaction: AmbienceReaction) => void) {
  const handle = (event: Event) => listener((event as CustomEvent<AmbienceReaction>).detail);
  window.addEventListener(EVENT, handle);
  return () => window.removeEventListener(EVENT, handle);
}

/** Som do mascote quando alguém brinca com ele: um "boop" ao cutucar, um baque leve ao aterrissar. */
export function playMascotSound(kind: "poke" | "land") {
  if (typeof window === "undefined" || !getAmbience().sounds) return;
  playSoftTone(kind === "poke" ? [783.99] : [196], kind === "land" ? 0.035 : 0.04);
}

let audio: AudioContext | undefined;

/** Um toque baixinho: duas notas para concluir, uma para criar. */
function playSoftTone(notes: number[], volume = 0.05) {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const start = audio.currentTime + 0.01;
    notes.forEach((frequency, index) => {
      const at = start + index * 0.09;
      const oscillator = audio!.createOscillator();
      const gain = audio!.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      oscillator.connect(gain).connect(audio!.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.4);
    });
  } catch {
    // Sem áudio disponível: segue em silêncio.
  }
}
