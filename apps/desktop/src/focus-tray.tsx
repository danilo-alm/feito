import { useEffect, useEffectEvent, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { focusState } from "@feito/core/domain/focus";
import { errorMessage } from "@feito/ui/client/api";
import { useFocusTrayAlwaysVisible } from "@feito/ui/client/device-preferences";
import { commandFocus, useSavedFocusMinutes } from "@feito/ui/client/focus";
import { cacheScope } from "@feito/ui/client/store";
import { PHASE_NAMES, useCurrentFocus } from "@feito/ui/components/focus";
import { useT } from "@feito/ui/components/language";
import { useToast } from "@feito/ui/components/ui";
import { detectTitlebar } from "./titlebar";

type Platform = "macos" | "linux";
const titlebar = detectTitlebar();
export const focusTrayPlatform = isTauri() && (titlebar === "macos" || titlebar === "linux") ? titlebar : null;

type TrayAction = "toggle" | "next";
type TrayClock = { mode: "idle" | "running" | "paused" | "waiting"; millis: number };
type Presentation = { clock: TrayClock; tooltip: string; overtime_tooltip?: string; glyphs?: number[] };

let cachedGlyphs: number[] | undefined;

/** Draw the menu-bar glyphs once. The native timer composes them at 2× as the time changes. */
function timerGlyphs() {
  if (cachedGlyphs) return cachedGlyphs;
  const characters = "0123456789:+";
  const width = 18;
  const height = 44;
  const canvas = document.createElement("canvas");
  canvas.width = width * characters.length;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.font = "500 28px -apple-system, system-ui";
  context.textAlign = "center";
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = context.measureText("8");
  const baseline = (height + actualBoundingBoxAscent - actualBoundingBoxDescent) / 2;
  for (const [index, char] of [...characters].entries()) {
    context.fillText(char, width * (index + 0.5), baseline, width);
  }
  const { data } = context.getImageData(0, 0, canvas.width, height);
  cachedGlyphs = [];
  for (let index = 0; index < characters.length; index++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        cachedGlyphs.push(data[4 * (y * canvas.width + index * width + x) + 3]!);
      }
    }
  }
  return cachedGlyphs;
}

export function FocusTray({ platform, workspaceReady }: { platform: Platform; workspaceReady: boolean }) {
  const t = useT();
  const toast = useToast();
  const { data } = useCurrentFocus(workspaceReady);
  const session = workspaceReady ? data?.session : undefined;
  const alwaysVisible = useFocusTrayAlwaysVisible();
  const savedFocusMinutes = useSavedFocusMinutes();
  const sending = useRef(false);
  const scope = cacheScope();
  const handleAction = useEffectEvent(async (action: TrayAction) => {
    if (!session || sending.current || scope !== cacheScope()) return;
    const state = focusState(session, Date.now());
    if (state.status === "ended") return;
    const command = action === "next" ? "next" : state.status === "paused" ? "resume"
      : state.status === "running" ? "pause" : undefined;
    if (!command) return;
    sending.current = true;
    try {
      await commandFocus(session, command, { startPaused: command === "next" });
    } catch (error) {
      if (cacheScope() === scope) toast(errorMessage(error), { bad: true });
    } finally {
      sending.current = false;
    }
  });

  useEffect(() => {
    if (platform !== "macos") return;
    const subscription = listen<TrayAction>("focus-tray-action", ({ payload }) => void handleAction(payload));
    void subscription.catch(console.error);
    return () => { void subscription.then((unsubscribe) => unsubscribe(), () => {}); };
  }, [platform]);

  useEffect(() => {
    const now = Date.now();
    const state = session ? focusState(session, now) : undefined;
    let presentation: Presentation | null = alwaysVisible ? {
      clock: { mode: "idle", millis: savedFocusMinutes * 60_000 },
      tooltip: t("Sem sessão de foco ativa"),
    } : null;
    if (state && state.status !== "ended") {
      const phase = t(PHASE_NAMES[state.phase]);
      const overtime = state.phase === "focus" ? t("Foco concluído") : t("Pausa concluída");
      const clock: TrayClock = {
        mode: state.status,
        millis: state.status === "running" ? now + state.remainingMs
          : state.status === "waiting" ? now - state.overtimeMs : state.remainingMs,
      };
      presentation = {
        clock,
        tooltip: state.status === "paused" ? `${phase} · ${t("Pausado")}` : phase,
        overtime_tooltip: overtime,
      };
    }
    if (presentation && platform === "macos") presentation.glyphs = timerGlyphs();
    void invoke("update_focus_tray", { presentation }).catch(console.error);
  }, [alwaysVisible, platform, savedFocusMinutes, session, t]);

  return null;
}
