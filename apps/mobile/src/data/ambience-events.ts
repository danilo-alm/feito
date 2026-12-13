import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { configureAmbienceSounds, type AmbienceSound } from "@feito/ui/client/ambience-events";

// The ambience's soft sounds on this device. When they play, and the mascot's reactions, come from
// `@feito/ui/client/ambience-events`, as on the web; the tones come from `scripts/sounds.mjs`.
const SOURCES: Record<AmbienceSound, number> = {
  create: require("../../assets/sounds/create.wav"),
  complete: require("../../assets/sounds/complete.wav"),
  poke: require("../../assets/sounds/poke.wav"),
};

const players = new Map<AmbienceSound, AudioPlayer>();
let audioMode: Promise<void> | undefined;

async function play(sound: AmbienceSound) {
  try {
    // Respect the silent switch and the audio already playing in other apps.
    audioMode ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: "mixWithOthers" })
      .catch((error) => { audioMode = undefined; throw error; });
    await audioMode;
    let player = players.get(sound);
    if (!player) {
      player = createAudioPlayer(SOURCES[sound]);
      players.set(sound, player);
    }
    await player.seekTo(0);
    player.play();
  } catch {
    // No audio available: carry on in silence.
  }
}

configureAmbienceSounds((sound) => void play(sound));
