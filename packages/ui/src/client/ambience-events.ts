"use client";

import { getAmbience } from "./ambience";

// Reações do ambiente às tarefas: o mascote olha quando uma tarefa é criada e comemora quando uma é concluída,
// e os sons suaves tocam junto. Nada disso sai do aparelho. O web toca os sons com Web Audio; o app nativo
// troca o tocador com `configureAmbienceSounds`.
export type AmbienceReaction = "create" | "complete";
export type AmbienceSound = AmbienceReaction | "poke";

const listeners = new Set<(reaction: AmbienceReaction) => void>();
let playSound: (sound: AmbienceSound) => void = (sound) => {
  if (typeof window === "undefined") return;
  if (sound === "poke") playSoftTone([783.99], 0.04);
  else playSoftTone(sound === "complete" ? [659.25, 987.77] : [523.25]);
};

export function configureAmbienceSounds(play: (sound: AmbienceSound) => void) {
  playSound = play;
}

export function reactToTask(reaction: AmbienceReaction) {
  if (getAmbience().sounds) playTaskSound(reaction);
  listeners.forEach((listener) => listener(reaction));
}

export function playTaskSound(reaction: AmbienceReaction) {
  playSound(reaction);
}

export function onTaskReaction(listener: (reaction: AmbienceReaction) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** O "boop" do mascote quando alguém o cutuca. */
export function playPokeSound() {
  if (getAmbience().sounds) playSound("poke");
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
