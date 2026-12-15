import { Button, HStack, Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, disabled, frame, tint } from "@expo/ui/swift-ui/modifiers";
import {
  RecordingPresets, requestRecordingPermissionsAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
} from "expo-audio";
import { File as FSFile } from "expo-file-system";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatDuration, type PendingFile } from "@feito/ui/client/attachments";
import { intlLocale } from "@feito/ui/client/locale";
import { claimAudio } from "../data/audio-session";
import { pendingAudioFile } from "../data/attachments";
import { useT } from "./i18n";
import { Field } from "./field";
import { NativeHost } from "./native-host";
import { fonts, useColors } from "./theme";

const WAVE_BARS = 32;
const EMPTY_WAVE = Array<number>(WAVE_BARS).fill(0.06);

type Phase = "starting" | "blocked" | "recording" | "paused" | "review";

type Props = {
  open: boolean;
  maxBytes: number;
  onClose: () => void;
  onRecorded: (file: PendingFile) => void;
  onPickFile: () => void;
};

/** Modal sheet for recording an audio attachment, reviewing it, naming it, and queuing it for upload. */
export function AudioRecorderModal({ open, maxBytes, onClose, onRecorded, onPickFile }: Props) {
  const [holding, setHolding] = useState(false);
  const close = useCallback(() => {
    setHolding(false);
    onClose();
  }, [onClose]);

  return (
    <Modal visible={open} presentationStyle="formSheet" animationType="slide"
      onRequestClose={() => { if (!holding) close(); }}>
      {open && <Recorder maxBytes={maxBytes} onClose={close} onRecorded={onRecorded} onPickFile={onPickFile} onHold={setHolding} />}
    </Modal>
  );
}

function Recorder({ maxBytes, onClose, onRecorded, onPickFile, onHold }: Omit<Props, "open"> & { onHold: (holding: boolean) => void }) {
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 100);

  const [phase, setPhase] = useState<Phase>("starting");
  const [name, setName] = useState("");
  const [bars, setBars] = useState<number[]>(EMPTY_WAVE);
  const [review, setReview] = useState<{ uri: string; durationMs: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const claimRef = useRef<ReturnType<typeof claimAudio> | null>(null);
  const uriRef = useRef<string | null>(null);
  const attachedRef = useRef(false);
  const stoppingRef = useRef(false);
  const mountedRef = useRef(true);
  const phaseRef = useRef<Phase>("starting");
  phaseRef.current = phase;

  const defaultName = useCallback(() => t("Gravação de {0}", [
    new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date()),
  ]), [t]);

  const releaseClaim = useCallback(() => {
    claimRef.current?.release();
    claimRef.current = null;
  }, []);

  const deleteTemp = useCallback(() => {
    const uri = uriRef.current;
    uriRef.current = null;
    if (!uri) return;
    try { new FSFile(uri).delete(); } catch {}
  }, []);

  const start = useCallback(async () => {
    stoppingRef.current = false;
    attachedRef.current = false;
    setReview(null);
    setBars(EMPTY_WAVE);
    setPhase("starting");
    onHold(false);
    deleteTemp();
    releaseClaim();

    const claim = claimAudio("recording");
    claimRef.current = claim;
    try {
      await claim.ready;
      const permission = await requestRecordingPermissionsAsync();
      if (!mountedRef.current) { releaseClaim(); return; }
      if (!permission.granted) {
        releaseClaim();
        setPhase("blocked");
        return;
      }
      await recorder.prepareToRecordAsync();
      if (!mountedRef.current) { releaseClaim(); return; }
      recorder.record();
      uriRef.current = recorder.uri ?? null;
      setName(defaultName());
      onHold(true);
      setPhase("recording");
    } catch {
      releaseClaim();
      if (mountedRef.current) setPhase("blocked");
    }
  }, [defaultName, deleteTemp, onHold, recorder, releaseClaim]);

  useEffect(() => {
    mountedRef.current = true;
    void start();
    return () => {
      mountedRef.current = false;
      if (phaseRef.current === "recording" || phaseRef.current === "paused") {
        void recorder.stop().catch(() => {});
      }
      releaseClaim();
      if (!attachedRef.current) deleteTemp();
    };
    // Run once on modal mount; restart is triggered explicitly.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "recording") return;
    const db = state.metering;
    const level = db === undefined ? 0.08 : Math.min(1, Math.max(0.06, (db + 60) / 60));
    setBars((current) => [...current.slice(1), level]);
  }, [phase, state.durationMillis, state.metering]);

  const stop = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setBusy(true);
    const elapsed = state.durationMillis;
    try {
      await recorder.stop();
      const uri = recorder.uri ?? state.url ?? uriRef.current;
      uriRef.current = uri;
      releaseClaim();
      if (!mountedRef.current) return;
      if (uri) {
        setReview({ uri, durationMs: elapsed });
        setPhase("review");
      } else {
        setPhase("blocked");
      }
    } catch {
      releaseClaim();
      if (mountedRef.current) setPhase("blocked");
    } finally {
      stoppingRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [recorder, releaseClaim, state.durationMillis, state.url]);

  useEffect(() => {
    if (phase === "recording" && state.fileSize > 0 && state.fileSize >= maxBytes * 0.95) {
      void stop();
    }
  }, [maxBytes, phase, state.fileSize, stop]);

  const pause = () => {
    recorder.pause();
    setPhase("paused");
  };

  const resume = () => {
    recorder.record();
    setPhase("recording");
  };

  const discard = async () => {
    if (phase === "recording" || phase === "paused") {
      try { await recorder.stop(); } catch {}
    }
    releaseClaim();
    deleteTemp();
    onClose();
  };

  const attach = () => {
    if (!review) return;
    attachedRef.current = true;
    const title = name.trim() || defaultName();
    onRecorded(pendingAudioFile(review.uri, title, review.durationMs));
    onClose();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 20) + 16 }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>
          {phase === "review" ? t("Áudio gravado")
            : phase === "recording" ? t("Gravando")
            : phase === "paused" ? t("Gravação pausada")
            : t("Gravar áudio")}
        </Text>
        <NativeHost matchContents>
          <Button onPress={() => void discard()} modifiers={[buttonStyle("glass"), buttonBorderShape("circle"),
            tint(colors.text2), accessibilityLabel(phase === "review" ? t("Descartar e fechar") : t("Fechar"))]}>
            <Image systemName="xmark" size={16} modifiers={[frame({ width: 22, height: 22 })]} />
          </Button>
        </NativeHost>
      </View>

      {phase === "starting" && (
        <View style={styles.center}>
          <ActivityIndicator color={colors.text2} />
        </View>
      )}

      {phase === "blocked" && (
        <View style={styles.body}>
          <View style={[styles.card, { backgroundColor: colors.surfaceRaised }]}>
            <SymbolView name="mic.slash" size={28} tintColor={colors.late} />
            <Text style={[styles.cardTitle, { color: colors.text }]}>{t("O Feito não tem acesso ao microfone")}</Text>
            <Text style={[styles.cardHint, { color: colors.text2 }]}>
              {t("Permita o microfone nas configurações do navegador ou do sistema e tente de novo.")}
            </Text>
          </View>
          <NativeHost matchContents={{ vertical: true }}>
            <HStack spacing={12}>
              <Button label={t("Enviar um arquivo")} onPress={() => { onClose(); onPickFile(); }} />
              <Button label={t("Tentar de novo")} onPress={() => void start()} modifiers={[buttonStyle("borderedProminent")]} />
            </HStack>
          </NativeHost>
        </View>
      )}

      {(phase === "recording" || phase === "paused") && (
        <View style={styles.body}>
          <View style={[styles.card, { backgroundColor: colors.surfaceRaised }]}>
            <View style={styles.timerRow}>
              <View style={[styles.dot, { backgroundColor: phase === "paused" ? colors.text3 : colors.late }]} />
              <Text style={[styles.timer, { color: colors.text }]} accessibilityLabel={t("Tempo gravado")}>
                {formatDuration(state.durationMillis)}
              </Text>
            </View>
            <View style={styles.wave} accessibilityElementsHidden>
              {bars.map((level, index) => (
                <View key={index} style={[styles.bar, {
                  height: `${Math.round(level * 100)}%`,
                  backgroundColor: phase === "paused" ? colors.text3 : colors.accent,
                }]} />
              ))}
            </View>
          </View>
          <NativeHost matchContents={{ vertical: true }}>
            <HStack spacing={12}>
              {phase === "paused"
                ? <Button label={t("Continuar")} systemImage="play.fill" onPress={resume} modifiers={[disabled(busy)]} />
                : <Button label={t("Pausar")} systemImage="pause.fill" onPress={pause} modifiers={[disabled(busy)]} />}
              <Button label={t("Parar")} systemImage="stop.fill" onPress={() => void stop()}
                modifiers={[buttonStyle("borderedProminent"), disabled(busy)]} />
            </HStack>
          </NativeHost>
          <Pressable onPress={() => void discard()} hitSlop={10} accessibilityRole="button" style={styles.discard}>
            <Text style={[styles.discardLabel, { color: colors.text2 }]}>{t("Descartar gravação")}</Text>
          </Pressable>
        </View>
      )}

      {phase === "review" && review && (
        <View style={styles.body}>
          <ReviewPlayer uri={review.uri} durationMs={review.durationMs} />
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.text2 }]}>{t("Nome")}</Text>
            <Field value={name} onChangeText={setName} maxLength={200} returnKeyType="done"
              placeholder={defaultName()} accessibilityLabel={t("Nome")} />
          </View>
          <NativeHost matchContents={{ vertical: true }}>
            <HStack spacing={12}>
              <Button label={t("Gravar de novo")} onPress={() => void start()} />
              <Button label={t("Anexar áudio")} onPress={attach} modifiers={[buttonStyle("borderedProminent")]} />
            </HStack>
          </NativeHost>
        </View>
      )}
    </View>
  );
}

function ReviewPlayer({ uri, durationMs }: { uri: string; durationMs: number }) {
  const t = useT();
  const colors = useColors();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const claimRef = useRef<ReturnType<typeof claimAudio> | null>(null);

  useEffect(() => () => {
    claimRef.current?.release();
    claimRef.current = null;
  }, []);

  useEffect(() => {
    if (!status.playing && claimRef.current) {
      claimRef.current.release();
      claimRef.current = null;
    }
  }, [status.playing]);

  async function toggle() {
    if (status.playing) {
      player.pause();
      return;
    }
    const claim = claimRef.current ?? claimAudio("playback");
    claimRef.current = claim;
    await claim.ready;
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
      await player.seekTo(0);
    }
    player.play();
  }

  const totalMs = status.duration > 0 ? Math.round(status.duration * 1000) : durationMs;
  const currentMs = Math.round(status.currentTime * 1000);
  const ratio = totalMs > 0 ? Math.min(1, Math.max(0, currentMs / totalMs)) : 0;

  return (
    <View style={[styles.playerCard, { backgroundColor: colors.surfaceRaised }]}>
      <NativeHost matchContents>
        <Button onPress={() => void toggle()} modifiers={[buttonStyle("borderedProminent"), buttonBorderShape("circle"),
          accessibilityLabel(status.playing ? t("Pausar {0}", [t("Áudio gravado")]) : t("Ouvir {0}", [t("Áudio gravado")]))]}>
          <Image systemName={status.playing ? "pause.fill" : "play.fill"} size={14} modifiers={[frame({ width: 20, height: 20 })]} />
        </Button>
      </NativeHost>
      <View style={styles.playerTrack}>
        <View style={[styles.trackBg, { backgroundColor: colors.line }]}>
          <View style={[styles.trackFill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: colors.accent }]} />
        </View>
        <View style={styles.timeRow}>
          <Text style={[styles.timeText, { color: colors.text2 }]}>{formatDuration(currentMs)}</Text>
          <Text style={[styles.timeText, { color: colors.text2 }]}>{formatDuration(totalMs)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 20, gap: 20 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontFamily: fonts.bold, fontSize: 20 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  body: { gap: 20 },
  card: { borderRadius: 24, padding: 20, alignItems: "center", gap: 14 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 16, textAlign: "center" },
  cardHint: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, textAlign: "center" },
  timerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  timer: { fontFamily: fonts.semibold, fontSize: 28, fontVariant: ["tabular-nums"] },
  wave: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 56, width: "100%", gap: 3 },
  bar: { flex: 1, borderRadius: 2, minHeight: 3 },
  discard: { alignSelf: "center", paddingVertical: 8, paddingHorizontal: 14 },
  discardLabel: { fontFamily: fonts.medium, fontSize: 15 },
  playerCard: { borderRadius: 24, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  playerTrack: { flex: 1, gap: 6 },
  trackBg: { height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: "100%", borderRadius: 2 },
  timeRow: { flexDirection: "row", justifyContent: "space-between" },
  timeText: { fontFamily: fonts.text, fontSize: 12, fontVariant: ["tabular-nums"] },
  fieldGroup: { gap: 8 },
  fieldLabel: { fontFamily: fonts.medium, fontSize: 13, paddingHorizontal: 6 },
});
