import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Animated, Easing } from "react-native";
import { G, parse, SvgAst, type XmlAST } from "react-native-svg";
import type { Mascot } from "@feito/ui/client/ambience";
import type { MascotMood } from "@feito/ui/client/mascot-motion";
import { mascotMotions, mascotPart } from "@feito/ui/client/mascot-poses";
import { accessoryArt, dressRig, MASCOT_MOOD_EFFECTS, MASCOT_RIG } from "@feito/ui/client/mascot-art";
import { seasonalAccessory } from "@feito/ui/client/seasonal";
import { useApp } from "../app-context";
import { useAmbience } from "../data/ambience";

// The web shows each species and mood with CSS classes over one drawing (`.mascot` in globals.css). SVG on the
// phone has no stylesheet, so the drawing is cut down here to what that CSS would show, with the same rules.

const EFFECTS = ["mc-e-happy", "mc-e-closed", "mc-e-dizzy", "mc-mo-o", "mc-mo-open", "mc-mo-sleep", "mc-confetti", "mc-zzz", "mc-hearts", "mc-stars", "mc-sweat"];
type Rule = { hide: string[]; show: string[] };
const MOODS: Partial<Record<MascotMood, Rule>> = {
  look: { hide: ["mc-mo-smile"], show: ["mc-mo-o"] },
  party: { hide: ["mc-e-open", "mc-mo-smile"], show: ["mc-e-happy", "mc-mo-open", "mc-confetti"] },
  sleep: { hide: ["mc-e-open", "mc-mo-smile"], show: ["mc-e-closed", "mc-mo-sleep", "mc-zzz"] },
  poke: { hide: ["mc-e-open", "mc-mo-smile"], show: ["mc-e-happy", "mc-mo-open", "mc-hearts"] },
  dizzy: { hide: ["mc-e-open", "mc-mo-smile"], show: ["mc-e-dizzy", "mc-mo-o", "mc-stars"] },
  held: { hide: ["mc-shadow", "mc-mo-smile"], show: ["mc-mo-o", "mc-sweat"] },
  fall: { hide: ["mc-shadow", "mc-mo-smile"], show: ["mc-mo-open"] },
  tug: { hide: ["mc-shadow", "mc-mo-smile"], show: ["mc-mo-o"] },
  glide: { hide: ["mc-shadow", "mc-e-open"], show: ["mc-e-happy"] },
  land: { hide: ["mc-e-open"], show: ["mc-e-closed"] },
  shake: { hide: ["mc-e-open"], show: ["mc-e-happy"] },
  yawn: { hide: ["mc-e-open", "mc-mo-smile"], show: ["mc-e-closed", "mc-mo-o"] },
  bored: { hide: ["mc-mo-smile"], show: ["mc-mo-sleep"] },
};
// Beaked mascots open the beak to yawn.
const BEAKS: readonly Mascot[] = ["pipoca", "picole", "tux"];

function ruleFor(species: Mascot, mood: MascotMood): Rule {
  const rule = MOODS[mood] ?? { hide: [], show: [] };
  if (mood !== "yawn" || !BEAKS.includes(species)) return rule;
  return { hide: [...rule.hide, "mc-mo-o"], show: [...rule.show.filter((name) => name !== "mc-mo-o"), "mc-mo-open"] };
}

/** Room around the 80×80 drawing for what goes past it: hats, confetti, the sleeping Zs. */
const PAD = 16;

const TAG = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z0-9:-]+="[^"]*")*)\s*(\/?)>|[^<]+/g;

/** The drawing with only the parts this species and mood show. */
function mascotXml(species: Mascot, mood: MascotMood, accessory: string) {
  const rule = ruleFor(species, mood);
  const hidden = (classes: string[], parent: string[]) =>
    classes.some((name) => name.startsWith("mc-only-") && name !== `mc-only-${species}`)
    || classes.some((name) => rule.hide.includes(name))
    || classes.some((name) => EFFECTS.includes(name) && !rule.show.includes(name))
    || (species === "tux" && (classes.includes("mc-cheek") || (parent.includes("mc-eyes") && !classes.includes("mc-only-tux"))));

  let out = "";
  let skip = 0;
  const parents: string[][] = [];
  for (const match of (dressRig(MASCOT_RIG, accessory) + MASCOT_MOOD_EFFECTS).matchAll(TAG)) {
    const [whole, closing, name, attrs = "", selfClosing] = match;
    if (!name) { if (!skip) out += whole; continue; }
    if (closing) {
      parents.pop();
      if (skip) skip -= 1;
      else out += whole;
      continue;
    }
    const classes = [...attrs.matchAll(/\sclass="([^"]*)"/g)].flatMap((item) => item[1]!.split(/\s+/));
    const parent = parents[parents.length - 1] ?? [];
    if (skip || hidden(classes, parent)) {
      if (!selfClosing) { skip += 1; parents.push(classes); }
      continue;
    }
    const kept = attrs.replace(/\s(?:class|style)="[^"]*"/g, "");
    const delay = /animation-delay:([\d.]+)s/.exec(attrs)?.[1];
    const artClass = classes.length ? ` class="${classes.join(" ")}"` : "";
    out += `<${name}${kept}${artClass}${delay ? ` data-delay="${delay}"` : ""}${selfClosing ? "/" : ""}>`;
    if (!selfClosing) parents.push(classes);
  }
  return `<svg viewBox="${-PAD} ${-PAD} ${80 + 2 * PAD} ${80 + 2 * PAD}">${out}</svg>`;
}

/** The seasonal accessory for today, as `useMascotAccessory` on the web. */
export function useMascotAccessory(species: Mascot) {
  const { seasonalAccessories } = useAmbience();
  const { reference } = useApp();
  const accessory = seasonalAccessories ? seasonalAccessory(reference) : null;
  return accessory ? accessoryArt(accessory, species) : "";
}

const AnimationTime = createContext<{ time: number; blink: number } | null>(null);

const ORIGINS: Record<string, readonly [number, number]> = {
  "mc-body": [40, 73], "mc-legL": [32, 63], "mc-legR": [48, 63],
  "mc-armL": [26, 46], "mc-armR": [54, 46], "mc-face": [40, 44], "mc-eyes": [40, 39],
  "mc-sprout": [40, 27], "mc-ears": [40, 29], "mc-tail": [60, 47], "mc-orbit": [40, 9],
  "mc-mo-o": [40, 49], "mc-beak-gape": [40, 47],
};

function artOrigin(part: string, node: XmlAST): readonly [number, number] {
  if (ORIGINS[part]) return ORIGINS[part];
  const child = node.children.find((entry) => typeof entry !== "string");
  const props = part === "mc-blink" && typeof child === "object" ? child.props : node.props;
  if (props.cx !== undefined || props.x !== undefined) return [Number(props.cx ?? props.x), Number(props.cy ?? props.y)];
  const point = typeof props.d === "string" ? props.d.match(/-?[\d.]+/g) : null;
  return point ? [Number(point[0]), Number(point[1])] : [40, 12];
}

function attachMotion(node: XmlAST, motions: ReturnType<typeof mascotMotions>, parent = "") {
  const classes = typeof node.props.class === "string" ? node.props.class.split(" ") : [];
  const childOfEffect = parent === "mc-hearts" || parent === "mc-confetti";
  const part = classes.find((name) => name in motions)
    ?? (childOfEffect ? `${parent}-piece` : parent === "mc-mo-open" && !classes.includes("mc-beak-low") ? "mc-beak-gape" : "");
  const motion = motions[part];
  const origin = motion ? artOrigin(part, node) : null;
  const delay = Number(node.props.dataDelay ?? 0) * 1000;
  delete node.props.class;
  delete node.props.dataDelay;
  for (const child of node.children) {
    if (typeof child !== "string") attachMotion(child, motions, classes[0]);
  }
  if (!motion || !origin) return;
  const Tag = node.Tag;
  node.Tag = function MovingPart(props) {
    const animation = useContext(AnimationTime);
    const elapsed = !animation ? null : part === "mc-blink" ? animation.blink : animation.time;
    return <G {...mascotPart(motion, origin, elapsed, delay)}><Tag {...props} /></G>;
  };
}

function FigureArt({ species, mood, accessory, size }: { species: Mascot; mood: MascotMood; accessory: string; size: number }) {
  const ast = useMemo(() => {
    const motions = mascotMotions(species, mood);
    return parse(mascotXml(species, mood, accessory), (svg) => {
      attachMotion(svg, motions);
      return svg;
    });
  }, [species, mood, accessory]);
  // The hats and the party effects go past the 80×80 box, which the web leaves visible: the native SVG clips at its
  // frame, so the drawing gets a margin around the box and spills out of the figure's place by the same amount.
  const margin = (size * PAD) / 80;
  return <SvgAst ast={ast} override={{ width: size + 2 * margin, height: size + 2 * margin, style: { margin: -margin } }} />;
}

function MotionClock({ running, children }: { running: boolean; children: React.ReactNode }) {
  const [elapsed, setElapsed] = useState({ time: 0, blink: performance.now() });
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    let frame = 0;
    let previous = -Infinity;
    const tick = (now: number) => {
      if (now - previous >= 30) {
        const clock = performance.now();
        setElapsed({ time: Math.max(0, clock - start), blink: clock });
        previous = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return <AnimationTime.Provider value={running ? elapsed : null}>{children}</AnimationTime.Provider>;
}

/** A mascot in the shared drawing, with motion on the screen and still previews in settings. */
export function MascotFigure({ species, mood = "idle", facing = "right", size = 64, animate = false }: {
  species: Mascot; mood?: MascotMood; facing?: "left" | "right"; size?: number; animate?: boolean;
}) {
  const accessory = useMascotAccessory(species);
  const direction = facing === "left" ? -1 : 1;
  const [scaleX] = useState(() => new Animated.Value(direction));
  useEffect(() => {
    if (!animate) { scaleX.setValue(direction); return; }
    const turn = Animated.timing(scaleX, { toValue: direction, duration: 250, easing: Easing.out(Easing.quad), useNativeDriver: true });
    turn.start();
    return () => turn.stop();
  }, [animate, direction, scaleX]);

  return (
    <Animated.View style={{ width: size, height: size, transform: [{ scaleX }] }}>
      <MotionClock key={mood} running={animate}>
        <FigureArt species={species} mood={mood} accessory={accessory} size={size} />
      </MotionClock>
    </Animated.View>
  );
}
