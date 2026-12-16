"use client";
import { useEffect, useRef, useState } from "react";
import type { Mascot } from "../client/ambience";
import { onTaskReaction, playPokeSound } from "../client/ambience-events";
import { MASCOT_SIZE, mountMascotMotion, type MascotMood } from "../client/mascot-motion";
import { hourIn } from "../client/greeting";
import { accessoryArt, CHUTE_BOX, chutePivot, dressRig, MASCOT_CHUTES, MASCOT_MOOD_EFFECTS, MASCOT_RIG } from "../client/mascot-art";
import { useMascotAccessory } from "./mascot-accessory";

export { releaseSpeed, throwSpeed, type MascotMood } from "../client/mascot-motion";

type MascotPose = { species: Mascot; mood?: MascotMood; facing?: "left" | "right"; size?: number };

/** O desenho do mascote, sem acessório e sem depender do app: serve também a páginas fora dele, como a landing. */
export function MascotArt({ species, mood = "idle", facing = "right", size = 64, accessory = "" }: MascotPose & { accessory?: string }) {
  return (
    <span className={`mascot mc-${species} mc-${mood}${facing === "left" ? " mc-left" : ""}`} style={{ width: size, height: size }}>
      <svg className="mascot-svg" viewBox="0 0 80 80" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: dressRig(MASCOT_RIG, accessory) + MASCOT_MOOD_EFFECTS }} />
    </span>
  );
}

/**
 * O pano do mascote, atrás dele e escondido até o arremesso. `mountMascotMotion` marca o estado em `data-state`
 * e usa `data-pivot` como eixo do balanço; o React não volta a mexer nesses atributos.
 */
export function MascotChute({ species, size = 64 }: { species: Mascot; size?: number }) {
  const art = MASCOT_CHUTES[species];
  const scale = size / 64;
  return (
    <svg className="mascot-chute" viewBox={`0 0 ${CHUTE_BOX.width} ${CHUTE_BOX.height}`} aria-hidden="true" focusable="false"
      data-pivot={chutePivot(species, size)}
      style={{
        left: CHUTE_BOX.left * scale, top: CHUTE_BOX.top * scale,
        width: CHUTE_BOX.width * scale, height: CHUTE_BOX.height * scale, ["--chute-rim" as string]: `${art.rim}px`,
      }}>
      <g className="mc-chute-cords" dangerouslySetInnerHTML={{ __html: art.cords }} />
      <g className="mc-chute-canopy" dangerouslySetInnerHTML={{ __html: art.canopy }} />
    </svg>
  );
}

/** O mascote parado num humor, sem andar: serve ao passeio e aos cartões dos Ajustes e do Perfil. */
export function MascotFigure({ species, ...pose }: MascotPose) {
  const accessory = useMascotAccessory();
  return <MascotArt species={species} {...pose} accessory={accessory ? accessoryArt(accessory, species) : ""} />;
}

/** Passeio do mascote pela borda de baixo da área principal. */
export function MascotWalk({ species, reacts, sleeps, timezone }: { species: Mascot; reacts: boolean; sleeps: boolean; timezone: string }) {
  const area = useRef<HTMLDivElement>(null);
  const pos = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const motion = useRef<ReturnType<typeof mountMascotMotion>>(null);
  const sleepSchedule = useRef({ sleeps, timezone });
  const [shown, setShown] = useState<{ mood: MascotMood; facing: "left" | "right" }>({ mood: "idle", facing: "right" });

  useEffect(() => {
    sleepSchedule.current = { sleeps, timezone };
  }, [sleeps, timezone]);

  useEffect(() => {
    if (!area.current || !pos.current || !button.current) return;
    const controller = mountMascotMotion({
      area: area.current,
      pos: pos.current,
      button: button.current,
      size: MASCOT_SIZE,
      showPose: (mood, facing) => {
        setShown((current) => current.mood === mood && current.facing === facing ? current : { mood, facing });
      },
      isNight: () => {
        const schedule = sleepSchedule.current;
        if (!schedule.sleeps) return false;
        const hour = hourIn(schedule.timezone);
        return hour >= 22 || hour < 6;
      },
      onPoke: playPokeSound,
    });
    motion.current = controller;
    return () => {
      controller.destroy();
      motion.current = null;
    };
  }, []);

  useEffect(() => {
    if (reacts) return onTaskReaction((kind) => motion.current?.react(kind));
  }, [reacts]);

  return (
    <div ref={area} className="mascot-walk" aria-hidden="true">
      <div ref={pos} className="mascot-pos">
        <MascotChute species={species} size={MASCOT_SIZE} />
        <button ref={button} type="button" className="mascot-grab" tabIndex={-1}>
          <MascotFigure species={species} mood={shown.mood} facing={shown.facing} size={MASCOT_SIZE} />
        </button>
      </div>
    </div>
  );
}
