// Gera os toques suaves do Ambiente como WAV, com as mesmas notas e o mesmo envelope de
// `playSoftTone` em packages/ui/src/client/ambience-events.ts: senoides que sobem em 15 ms
// e somem em 350 ms, cada nota 90 ms depois da anterior. `node scripts/sounds.mjs`.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RATE = 44100;
const SOUNDS = {
  create: { notes: [523.25], volume: 0.05 },
  complete: { notes: [659.25, 987.77], volume: 0.05 },
  poke: { notes: [783.99], volume: 0.04 },
};
// O volume do web é baixo para uma saída que o sistema amplifica pouco; no aparelho, o volume
// do sistema já regula, então o toque sai mais cheio sem perder a suavidade.
const GAIN = 6;

function render({ notes, volume }) {
  const length = Math.ceil((0.01 + (notes.length - 1) * 0.09 + 0.4) * RATE);
  const samples = new Float32Array(length);
  notes.forEach((frequency, index) => {
    const start = 0.01 + index * 0.09;
    for (let i = 0; i < length; i += 1) {
      const t = i / RATE - start;
      if (t < 0 || t > 0.4) continue;
      const peak = volume * GAIN;
      const envelope = t < 0.015 ? peak * (t / 0.015) : peak * Math.pow(0.0001 / peak, (t - 0.015) / (0.35 - 0.015));
      samples[i] += Math.sin(2 * Math.PI * frequency * t) * (t > 0.35 ? 0 : envelope);
    }
  });
  const data = Buffer.alloc(length * 2);
  samples.forEach((value, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVE", 8);
  header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

for (const [name, sound] of Object.entries(SOUNDS)) {
  writeFileSync(fileURLToPath(new URL(`../assets/sounds/${name}.wav`, import.meta.url)), render(sound));
}
