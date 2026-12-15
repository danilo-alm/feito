import { Button, Image as SwiftImage, Menu } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonStyle, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Text } from "./text";
import type { TaskAttachment, TaskDetail } from "@feito/core/types";
import { ApiFailure, errorMessage } from "@feito/ui/client/api";
import {
  attachmentLimits, discardUpload, formatBytes, formatDuration, removeAttachment, retryUpload, useAttachments, useUploads,
  type Upload,
} from "@feito/ui/client/attachments";
import { useApp } from "../app-context";
import { cacheAttachment, openAttachment } from "../data/attachments";
import { claimAudio } from "../data/audio-session";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { confirm } from "./prompt";
import { fonts, useColors } from "./theme";

const PHOTOS_SHOWN = 6;
const EAGER_AUDIO_BYTES = 2 * 1024 * 1024;

/** Renders the task's attachments (photo grid, audio players, file rows, and pending uploads). */
export function TaskAttachmentsSection({ task }: { task: TaskDetail }) {
  const t = useT();
  const colors = useColors();
  const query = useAttachments(task.id);
  const uploads = useUploads(task.id);
  const [allPhotos, setAllPhotos] = useState(false);

  const page = query.data;
  const attachments = page?.attachments ?? [];
  const photos = attachments.filter(({ kind }) => kind === "image");
  const shown = allPhotos ? photos : photos.slice(0, PHOTOS_SHOWN);
  const total = page ? attachments.length : task.attachmentCount;
  const failed = !page && !!query.error;

  if (!total && !uploads.length) return null;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">{t("Anexos")}</Text>
        {total > 0 && <Text style={[styles.count, { color: colors.text2 }]}>{total}</Text>}
      </View>

      {!page && !failed && (
        <View style={[styles.card, styles.centerRow, { backgroundColor: colors.surfaceRaised }]}>
          <ActivityIndicator color={colors.text2} />
        </View>
      )}

      {failed && (
        <View style={[styles.card, styles.errorRow, { backgroundColor: colors.surfaceRaised }]}>
          <View style={styles.grow}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>{t("Não foi possível carregar os anexos.")}</Text>
            <Text style={[styles.rowMeta, { color: colors.late }]}>{errorMessage(query.error)}</Text>
          </View>
          <NativeHost matchContents>
            <Button label={t("Tentar de novo")} onPress={() => void query.reload()} />
          </NativeHost>
        </View>
      )}

      {photos.length > 0 && (
        <PhotoGrid photos={shown} hiddenCount={photos.length - shown.length} onShowAll={() => setAllPhotos(true)} />
      )}

      {attachments.map((attachment) => attachment.kind === "image" ? null
        : attachment.kind === "audio" ? <AudioRow key={attachment.id} attachment={attachment} />
        : <FileRow key={attachment.id} attachment={attachment} />)}

      {uploads.map((upload) => <UploadRow key={upload.id} upload={upload} />)}
    </View>
  );
}

function useAttachmentActions() {
  const app = useApp();
  const t = useT();

  const open = async (attachment: TaskAttachment) => {
    try {
      await openAttachment(attachment);
    } catch (error) {
      app.toast(errorMessage(error), { bad: true });
    }
  };

  const remove = async (attachment: TaskAttachment) => {
    const ok = await confirm(
      t("Excluir “{0}”?", [attachment.name]),
      t("A exclusão é permanente e não dá para desfazer."),
      t("Excluir"),
      true,
    );
    if (ok) await app.run(() => removeAttachment(attachment));
  };

  return { open, remove };
}

function PhotoGrid({ photos, hiddenCount, onShowAll }: {
  photos: TaskAttachment[];
  hiddenCount: number;
  onShowAll: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const { width } = useWindowDimensions();
  const gap = 8;
  const tileSize = Math.floor((width - 32 - gap * 2) / 3);

  return (
    <View style={[styles.photoGrid, { gap }]}>
      {photos.map((photo) => <PhotoTile key={photo.id} photo={photo} size={tileSize} />)}
      {hiddenCount > 0 && (
        <Pressable onPress={onShowAll} accessibilityRole="button"
          accessibilityLabel={t("Mostrar mais {0} fotos", [hiddenCount])}
          style={[styles.photoTile, styles.moreTile, { width: tileSize, height: tileSize, backgroundColor: colors.surfaceRaised }]}>
          <Text style={[styles.moreLabel, { color: colors.text }]}>+{hiddenCount}</Text>
        </Pressable>
      )}
    </View>
  );
}

function PhotoTile({ photo, size }: { photo: TaskAttachment; size: number }) {
  const t = useT();
  const colors = useColors();
  const { open, remove } = useAttachmentActions();
  const [opening, setOpening] = useState(false);

  const handleOpen = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await open(photo);
    } finally {
      setOpening(false);
    }
  };

  return (
    <View style={[styles.photoTile, { width: size, height: size, backgroundColor: colors.surfaceRaised }]}>
      <Pressable onPress={() => void handleOpen()} accessibilityRole="button"
        accessibilityLabel={t("Abrir {0}", [photo.name])} style={styles.photoPress}>
        {photo.thumbnail
          ? <Image source={{ uri: `data:image/jpeg;base64,${photo.thumbnail}` }} style={styles.photoImg} resizeMode="cover" />
          : <SymbolView name="photo" size={26} tintColor={colors.text2} />}
        {opening && (
          <View style={[StyleSheet.absoluteFill, styles.photoBusy, { backgroundColor: colors.scrim }]}>
            <ActivityIndicator color="#fff" />
          </View>
        )}
      </Pressable>
      <View style={styles.photoMenu}>
        <NativeHost matchContents>
          <Menu label={<SwiftImage systemName="ellipsis" size={13} modifiers={[frame({ width: 22, height: 22 })]} />}
            modifiers={[buttonStyle("plain"), tint(colors.text2), accessibilityLabel(t("Ações de {0}", [photo.name]))]}>
            <Button label={t("Abrir")} systemImage="eye" onPress={() => void handleOpen()} />
            <Button label={t("Excluir")} systemImage="trash" role="destructive" onPress={() => void remove(photo)} />
          </Menu>
        </NativeHost>
      </View>
    </View>
  );
}

function AudioRow({ attachment }: { attachment: TaskAttachment }) {
  const t = useT();
  const colors = useColors();
  const app = useApp();
  const { open, remove } = useAttachmentActions();
  const [wanted, setWanted] = useState(attachment.size <= EAGER_AUDIO_BYTES);
  const [autoPlay, setAutoPlay] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!wanted) return;
    let active = true;
    setLoading(true);
    cacheAttachment(attachment).then(
      (file) => { if (active) { setUri(file.uri); setLoading(false); } },
      (error: unknown) => {
        if (!active) return;
        setLoading(false);
        setWanted(false);
        setAutoPlay(false);
        app.toast(errorMessage(error), { bad: true });
      },
    );
    return () => { active = false; };
  }, [app, attachment, wanted]);

  const title = attachment.name.replace(/\.[^.]{1,5}$/, "");

  return (
    <View style={[styles.card, styles.audioCard, { backgroundColor: colors.surfaceRaised }]}>
      <View style={styles.audioHead}>
        <View style={styles.grow}>
          <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
          <Text style={[styles.rowMeta, { color: colors.text2 }]}>
            {[formatBytes(attachment.size), attachment.durationMs && formatDuration(attachment.durationMs)].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <NativeHost matchContents>
          <Menu label={<SwiftImage systemName="ellipsis" size={16} modifiers={[frame({ width: 24, height: 24 })]} />}
            modifiers={[buttonStyle("plain"), tint(colors.text2), accessibilityLabel(t("Ações de {0}", [attachment.name]))]}>
            <Button label={t("Abrir")} systemImage="eye" onPress={() => void open(attachment)} />
            <Button label={t("Excluir")} systemImage="trash" role="destructive" onPress={() => void remove(attachment)} />
          </Menu>
        </NativeHost>
      </View>

      {uri ? (
        <AttachmentAudioPlayer uri={uri} title={title} durationMs={attachment.durationMs} autoPlay={autoPlay} />
      ) : (
        <View style={styles.playerRow}>
          <Pressable onPress={() => { setAutoPlay(true); setWanted(true); }} disabled={loading}
            accessibilityRole="button" accessibilityLabel={t("Ouvir {0}", [title])}
            style={[styles.playButton, { backgroundColor: colors.accent }]}>
            {loading ? <ActivityIndicator size="small" color={colors.onAccent} />
              : <SymbolView name="play.fill" size={13} tintColor={colors.onAccent} />}
          </Pressable>
          <View style={styles.trackWrap}>
            <View style={[styles.trackBg, { backgroundColor: colors.line }]}>
              <View style={[styles.trackFill, { width: "0%", backgroundColor: colors.accent }]} />
            </View>
          </View>
          {attachment.durationMs !== null && (
            <Text style={[styles.timeText, { color: colors.text2 }]}>{formatDuration(attachment.durationMs)}</Text>
          )}
        </View>
      )}
    </View>
  );
}

function AttachmentAudioPlayer({ uri, title, durationMs, autoPlay }: {
  uri: string;
  title: string;
  durationMs: number | null;
  autoPlay: boolean;
}) {
  const t = useT();
  const colors = useColors();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const claimRef = useRef<ReturnType<typeof claimAudio> | null>(null);
  const autoPlayedRef = useRef(false);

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

  const startPlayback = async () => {
    const claim = claimRef.current ?? claimAudio("playback");
    claimRef.current = claim;
    await claim.ready;
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
      await player.seekTo(0);
    }
    player.play();
  };

  useEffect(() => {
    if (!autoPlay || autoPlayedRef.current || !status.isLoaded) return;
    autoPlayedRef.current = true;
    void startPlayback();
  }, [autoPlay, status.isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (status.playing) player.pause();
    else void startPlayback();
  };

  const totalMs = status.duration > 0 ? Math.round(status.duration * 1000) : (durationMs ?? 0);
  const currentMs = Math.round(status.currentTime * 1000);
  const ratio = totalMs > 0 ? Math.min(1, Math.max(0, currentMs / totalMs)) : 0;

  return (
    <View style={styles.playerRow}>
      <Pressable onPress={toggle} accessibilityRole="button"
        accessibilityLabel={status.playing ? t("Pausar {0}", [title]) : t("Ouvir {0}", [title])}
        style={[styles.playButton, { backgroundColor: colors.accent }]}>
        <SymbolView name={status.playing ? "pause.fill" : "play.fill"} size={13} tintColor={colors.onAccent} />
      </Pressable>
      <View style={styles.trackWrap}>
        <View style={[styles.trackBg, { backgroundColor: colors.line }]}>
          <View style={[styles.trackFill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: colors.accent }]} />
        </View>
      </View>
      <Text style={[styles.timeText, { color: colors.text2 }]}>
        {status.playing || currentMs > 0 ? formatDuration(currentMs) : totalMs > 0 ? formatDuration(totalMs) : "0:00"}
      </Text>
    </View>
  );
}

function FileRow({ attachment }: { attachment: TaskAttachment }) {
  const t = useT();
  const colors = useColors();
  const { open, remove } = useAttachmentActions();
  const [opening, setOpening] = useState(false);

  const extension = /\.([a-z0-9]{1,5})$/i.exec(attachment.name)?.[1].toUpperCase();
  const meta = [extension, formatBytes(attachment.size), attachment.durationMs && formatDuration(attachment.durationMs)].filter(Boolean).join(" · ");

  const handleOpen = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await open(attachment);
    } finally {
      setOpening(false);
    }
  };

  return (
    <View style={[styles.card, styles.row, { backgroundColor: colors.surfaceRaised }]}>
      <Pressable onPress={() => void handleOpen()} accessibilityRole="button"
        accessibilityLabel={t("Abrir {0}", [attachment.name])} style={styles.rowPress}>
        {opening ? <ActivityIndicator size="small" color={colors.text2} style={styles.rowIcon} />
          : <SymbolView name={attachment.kind === "video" ? "film" : "doc"} size={20} tintColor={colors.text2} style={styles.rowIcon} />}
        <View style={styles.grow}>
          <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{attachment.name}</Text>
          <Text style={[styles.rowMeta, { color: colors.text2 }]} numberOfLines={1}>{meta}</Text>
        </View>
      </Pressable>
      <NativeHost matchContents>
        <Menu label={<SwiftImage systemName="ellipsis" size={16} modifiers={[frame({ width: 24, height: 24 })]} />}
          modifiers={[buttonStyle("plain"), tint(colors.text2), accessibilityLabel(t("Ações de {0}", [attachment.name]))]}>
          <Button label={t("Abrir")} systemImage="eye" onPress={() => void handleOpen()} />
          <Button label={t("Excluir")} systemImage="trash" role="destructive" onPress={() => void remove(attachment)} />
        </Menu>
      </NativeHost>
    </View>
  );
}

function UploadRow({ upload }: { upload: Upload }) {
  const t = useT();
  const colors = useColors();
  const { file, status, progress } = upload;
  const bad = status === "failed" || status === "rejected";
  const percent = progress === undefined ? undefined : Math.round(progress * 100);
  const tooLarge = upload.error instanceof ApiFailure && upload.error.code === "ATTACHMENT_TOO_LARGE";
  const icon = file.type.startsWith("image/") ? "photo" : file.type.startsWith("audio/") ? "mic" : "doc";

  const statusText = tooLarge
    ? t("Tem {0}. O limite é {1} por arquivo.", [formatBytes(file.size), formatBytes(attachmentLimits().maxBytes)])
    : bad ? errorMessage(upload.error)
    : status === "waiting" ? t("Na fila")
    : percent === undefined ? t("Enviando…")
    : t("Enviando, {0}%", [percent]);

  return (
    <View style={[styles.card, styles.row, { backgroundColor: colors.surfaceRaised }]}
      accessibilityLiveRegion={bad ? "assertive" : "none"}>
      <SymbolView name={icon} size={20} tintColor={bad ? colors.late : colors.text2} style={styles.rowIcon} />
      <View style={styles.grow}>
        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{file.name}</Text>
        <Text style={[styles.rowMeta, { color: bad ? colors.late : colors.text2 }]}>{statusText}</Text>
      </View>
      {status === "failed" && (
        <NativeHost matchContents>
          <Button label={t("Tentar de novo")} onPress={() => retryUpload(upload)} />
        </NativeHost>
      )}
      <Pressable onPress={() => discardUpload(upload)} hitSlop={8} accessibilityRole="button"
        accessibilityLabel={bad ? t("Remover {0}", [file.name]) : t("Cancelar envio de {0}", [file.name])}
        style={styles.cancelButton}>
        <SymbolView name="xmark" size={14} weight="medium" tintColor={colors.text2} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6, paddingRight: 2 },
  heading: { fontFamily: fonts.bold, fontSize: 17 },
  count: { fontFamily: fonts.text, fontSize: 14 },
  card: { borderRadius: 20 },
  centerRow: { height: 64, alignItems: "center", justifyContent: "center" },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  photoGrid: { flexDirection: "row", flexWrap: "wrap" },
  photoTile: { borderRadius: 16, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  photoPress: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  photoImg: { width: "100%", height: "100%" },
  photoBusy: { alignItems: "center", justifyContent: "center" },
  photoMenu: { position: "absolute", top: 6, right: 6, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.45)", padding: 2 },
  moreTile: { borderRadius: 16 },
  moreLabel: { fontFamily: fonts.semibold, fontSize: 18 },
  audioCard: { padding: 14, gap: 12 },
  audioHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  playerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  playButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  trackWrap: { flex: 1 },
  trackBg: { height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: "100%", borderRadius: 2 },
  timeText: { fontFamily: fonts.text, fontSize: 12, fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  rowPress: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  rowIcon: { width: 22, height: 22 },
  rowTitle: { fontFamily: fonts.medium, fontSize: 15 },
  rowMeta: { fontFamily: fonts.text, fontSize: 13 },
  cancelButton: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
