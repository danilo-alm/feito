import { Button, Image, Menu } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonStyle, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import type { TaskComment, TaskComments as Comments, TaskDetail } from "@feito/core/types";
import { commentsKey, createComment, editComment, isTemporaryComment, loadComments, removeComment } from "@feito/ui/client/comment-mutations";
import { commentTimeLabel } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useDeviceSettings } from "../data/device-settings";
import { useT } from "./i18n";
import { Markdown } from "./markdown";
import { NativeHost } from "./native-host";
import { confirm } from "./prompt";
import { Text, TextInput } from "./text";
import { fonts, useColors } from "./theme";

const MAX_COMMENT = 10_000;

/** The author's name and initial: an account has one person, and the local space has no e-mail. */
function useAuthor() {
  const t = useT();
  const email = useApp().me.user.email;
  const name = email ? email.split("@")[0]! : t("Você");
  return { name, initial: (name.trim()[0] ?? "?").toLocaleUpperCase() };
}

function Avatar({ initial }: { initial: string }) {
  const colors = useColors();
  return (
    <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[styles.initial, { color: colors.accentText }]}>{initial}</Text>
    </View>
  );
}

/** A task's comments, as the web's `TaskComments` on a phone: a list that folds away and the field to comment below it. */
export function TaskComments({ task }: { task: TaskDetail }) {
  const t = useT();
  const colors = useColors();
  const query = useQuery<Comments>(commentsKey(task.id), () => loadComments(task.id));
  const comments = query.data?.comments ?? [];
  const count = query.data ? comments.length : task.commentCount;
  const [open, setOpen] = useState(true);
  return (
    <View style={styles.section} accessibilityLabel={t("Comentários")}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">{t("Comentários")}</Text>
        {count > 0 && <Text style={[styles.count, { color: colors.text2 }]}>{count}</Text>}
        <View style={styles.grow} />
        {count > 0 && (
          <Pressable onPress={() => setOpen(!open)} hitSlop={10} accessibilityRole="button"
            accessibilityLabel={open ? t("Recolher seção") : t("Expandir seção")} style={styles.headAction}>
            <SymbolView name={open ? "chevron.down" : "chevron.right"} size={17} weight="medium" tintColor={colors.text2} />
          </Pressable>
        )}
      </View>
      {open && count > 0 && (
        !query.data ? (
          <View style={styles.status}>
            {query.error && !query.loading ? (
              <Pressable onPress={() => void query.reload()} accessibilityRole="button">
                <Text style={[styles.link, { color: colors.accentText }]}>{t("Tentar de novo")}</Text>
              </Pressable>
            ) : <ActivityIndicator color={colors.text2} />}
          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surfaceRaised }]}>
            {comments.map((comment, index) => <CommentItem key={comment.id} comment={comment} first={index === 0} />)}
          </View>
        )
      )}
      <CommentComposer taskId={task.id} />
    </View>
  );
}

function CommentItem({ comment, first }: { comment: TaskComment; first: boolean }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const author = useAuthor();
  const { spellcheck } = useDeviceSettings();
  const [draft, setDraft] = useState<string | null>(null);
  const pending = isTemporaryComment(comment.id);
  const time = commentTimeLabel(comment.createdAt, app.reference, app.me.preferences.timezone, app.timeFormat);

  const remove = async () => {
    const ok = await confirm(t("Excluir comentário?"), t("A exclusão é permanente e não dá para desfazer."), t("Excluir"), true);
    if (ok) await app.run(() => removeComment(comment));
  };
  const save = () => {
    const body = draft?.trim() ?? "";
    if (!body) return;
    setDraft(null);
    if (body !== comment.body) void app.run(() => editComment(comment, body));
  };

  return (
    <View style={[styles.item, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, pending && styles.pending]}>
      <Avatar initial={author.initial} />
      <View style={styles.main}>
        <View style={styles.meta}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{author.name}</Text>
          <Text style={[styles.time, { color: colors.text2 }]}>{time}</Text>
          {!!comment.editedAt && <Text style={[styles.time, { color: colors.text3 }]}>{t("(editado)")}</Text>}
          <View style={styles.grow} />
          {draft === null && !pending && (
            <NativeHost matchContents>
              <Menu label={<Image systemName="ellipsis" size={15} modifiers={[frame({ width: 28, height: 24 })]} />}
                modifiers={[buttonStyle("plain"), tint(colors.text2), accessibilityLabel(t("Ações do comentário"))]}>
                <Button label={t("Editar")} systemImage="pencil" onPress={() => setDraft(comment.body)} />
                <Button label={t("Excluir")} systemImage="trash" role="destructive" onPress={() => void remove()} />
              </Menu>
            </NativeHost>
          )}
        </View>
        {draft === null ? <Markdown>{comment.body}</Markdown> : (
          <View style={styles.edit}>
            <TextInput spellCheck={spellcheck} value={draft} onChangeText={setDraft} multiline autoFocus maxLength={MAX_COMMENT}
              selectionColor={colors.accent} style={[styles.field, styles.editField, { color: colors.text, borderColor: colors.line }]}
              accessibilityLabel={t("Editar comentário")} />
            <View style={styles.editActions}>
              <Pressable onPress={() => setDraft(null)} hitSlop={8} accessibilityRole="button">
                <Text style={[styles.link, { color: colors.text2 }]}>{t("Cancelar")}</Text>
              </Pressable>
              <Pressable onPress={save} disabled={!draft.trim()} hitSlop={8} accessibilityRole="button" accessibilityState={{ disabled: !draft.trim() }}>
                <Text style={[styles.link, { color: draft.trim() ? colors.accentText : colors.text3 }]}>{t("Salvar")}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

/** The field to comment, in a pill like the subtask field, with the send button once there is text. */
function CommentComposer({ taskId }: { taskId: string }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const { spellcheck } = useDeviceSettings();
  const [draft, setDraft] = useState("");
  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    const created = await app.run(() => createComment(taskId, body));
    // The write failed: the text goes back to the field if it is still empty.
    if (!created) setDraft((current) => current || body);
  };
  return (
    <View style={[styles.composer, { backgroundColor: colors.surfaceRaised }]}>
      <TextInput spellCheck={spellcheck} value={draft} onChangeText={setDraft} multiline maxLength={MAX_COMMENT}
        placeholder={t("Comentar")} placeholderTextColor={colors.text2} selectionColor={colors.accent}
        style={[styles.field, { color: colors.text }]} accessibilityLabel={t("Comentar")} />
      {!!draft.trim() && (
        <Pressable onPress={() => void send()} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("Enviar comentário")}>
          <SymbolView name="arrow.up.circle.fill" size={30} tintColor={colors.accent} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6, paddingRight: 2 },
  headAction: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.bold, fontSize: 17 },
  count: { fontFamily: fonts.text, fontSize: 14 },
  grow: { flex: 1, minWidth: 0 },
  status: { height: 64, alignItems: "center", justifyContent: "center" },
  card: { borderRadius: 28, overflow: "hidden", paddingVertical: 4 },
  item: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  pending: { opacity: 0.6 },
  avatar: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", marginTop: 1 },
  initial: { fontFamily: fonts.semibold, fontSize: 14 },
  main: { flex: 1, minWidth: 0, gap: 4 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  name: { fontFamily: fonts.semibold, fontSize: 14, flexShrink: 1 },
  time: { fontFamily: fonts.text, fontSize: 13 },
  edit: { gap: 8 },
  editField: { flex: 0, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, minHeight: 64 },
  editActions: { flexDirection: "row", justifyContent: "flex-end", gap: 20 },
  link: { fontFamily: fonts.semibold, fontSize: 15 },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 20, paddingRight: 10, minHeight: 52, borderRadius: 26 },
  field: { flex: 1, fontFamily: fonts.text, fontSize: 16, lineHeight: 22, paddingVertical: 14, maxHeight: 160 },
});
