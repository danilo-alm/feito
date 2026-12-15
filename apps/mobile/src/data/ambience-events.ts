import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import type { AmbienceReaction } from "@feito/ui/client/ambience-events";
import { getAmbience } from "./ambience";
import { audioReady } from "./audio-session";

// Reações do ambiente às tarefas, como `client/ambience-events.ts` no web: o mascote olha quando uma tarefa é criada e
// comemora quando uma é concluída, e os sons suaves tocam junto. Os toques vêm de `scripts/sounds.mjs`.
const SOURCES = {
  create: require("../../assets/sounds/create.wav"),
  complete: require("../../assets/sounds/complete.wav"),
  poke: require("../../assets/sounds/poke.wav"),
};
type Sound = keyof typeof SOURCES;

const players = new Map<Sound, AudioPlayer>();
const listeners = new Set<(reaction: AmbienceReaction) => void>();

async function play(sound: Sound) {
  try {
    // Respect the silent switch and the audio already playing in other apps, unless an attachment is playing or recording.
    await audioReady();
    let player = players.get(sound);
    if (!player) {
      player = createAudioPlayer(SOURCES[sound]);
      players.set(sound, player);
    }
    await player.seekTo(0);
    player.play();
  } catch {
    // Sem áudio disponível: segue em silêncio.
  }
}

export function playTaskSound(reaction: AmbienceReaction) {
  void play(reaction);
}

export function reactToTask(reaction: AmbienceReaction) {
  if (getAmbience().sounds) playTaskSound(reaction);
  listeners.forEach((listener) => listener(reaction));
}

export function onTaskReaction(listener: (reaction: AmbienceReaction) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** O "boop" do mascote quando alguém o cutuca. */
export function playPokeSound() {
  if (getAmbience().sounds) void play("poke");
}
