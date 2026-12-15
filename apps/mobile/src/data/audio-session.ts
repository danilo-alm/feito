import { setAudioModeAsync } from "expo-audio";

// The app's single audio session. The ambience's soft sounds respect the silent switch and mix with other
// apps; an attachment someone chose to hear plays even in silent mode; recording needs the microphone.
// Whoever needs more than the ambience claims it while in use, and the strongest claim wins.
type Use = "ambient" | "playback" | "recording";

const MODES = {
  ambient: { playsInSilentMode: false, interruptionMode: "mixWithOthers", allowsRecording: false },
  playback: { playsInSilentMode: true, interruptionMode: "doNotMix", allowsRecording: false },
  recording: { playsInSilentMode: true, interruptionMode: "doNotMix", allowsRecording: true },
} as const;
const STRENGTH: Use[] = ["ambient", "playback", "recording"];

const claims = new Map<symbol, Use>();
let applied: Use | undefined;
let queue: Promise<void> = Promise.resolve();

function wanted(): Use {
  let use: Use = "ambient";
  for (const claim of claims.values()) if (STRENGTH.indexOf(claim) > STRENGTH.indexOf(use)) use = claim;
  return use;
}

/** Applies the mode the current claims ask for, one change at a time. */
function apply() {
  queue = queue.then(async () => {
    const next = wanted();
    if (next === applied) return;
    try {
      await setAudioModeAsync(MODES[next]);
      applied = next;
    } catch {
      applied = undefined;
    }
  });
  return queue;
}

/** Waits until the session is ready for the ambience's sounds. */
export const audioReady = () => apply();

/** Holds the session in `use` until the returned release runs. */
export function claimAudio(use: Exclude<Use, "ambient">) {
  const claim = Symbol(use);
  claims.set(claim, use);
  const ready = apply();
  return {
    ready,
    release: () => {
      if (claims.delete(claim)) void apply();
    },
  };
}
