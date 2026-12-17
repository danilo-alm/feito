import { SymbolView } from "expo-symbols";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ApiFailure, errorMessage } from "@feito/ui/client/api";
import { translateMessage } from "@feito/ui/client/locale";
import { bringLabel, countWord } from "@feito/ui/client/bring-labels";
import { serverHost } from "@feito/ui/client/server-address";
import type { SpaceCounts } from "@feito/core/portability/bring";
import { bringLocal } from "../data/workspace";
import { useT } from "./i18n";
import { currentOffer, offerLocalSpace, subscribeOffer } from "./local-offer";
import { Primary } from "./space-settings";
import { Text } from "./text";
import { fonts, useColors } from "./theme";

/**
 * After a new account opens on an iPhone whose local space has tasks: bring them along, or keep the two apart.
 * It lives above the shell, which starts over when the open space changes.
 */
export function BringLocalHost() {
  const offered = useSyncExternalStore(subscribeOffer, currentOffer);
  return (
    <Modal visible={!!offered} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => offerLocalSpace()}>
      {offered && <BringLocal key={offered.origin + offered.email} {...offered} />}
    </Modal>
  );
}

function BringLocal({ offer, origin, email }: NonNullable<ReturnType<typeof currentOffer>>) {
  const t = useT();
  const colors = useColors();
  const host = serverHost(origin);
  // An empty account takes the local space by default; one with tasks keeps it apart unless asked.
  const [bringing, setBringing] = useState(offer.account.empty);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => setFailure(""), [bringing]);
  const close = () => offerLocalSpace();

  const decide = async () => {
    if (busy) return;
    if (!bringing) { close(); return; }
    setFailure("");
    setBusy(true);
    try {
      await bringLocal(offer.account.empty);
      close();
    } catch (error) {
      setFailure(error instanceof Error && !(error instanceof ApiFailure) ? translateMessage(error.message) : errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.connect}>
      <View style={styles.head}>
        <Pressable onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel={t("Fechar")}
          style={[styles.close, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <SymbolView name="xmark" size={15} weight="semibold" tintColor={colors.text} />
        </Pressable>
        <Text style={[styles.headTitle, { color: colors.text }]}>{t("Conectar a um servidor")}</Text>
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {offer.account.empty ? t("Levar suas tarefas para {0}?", [host]) : t("A conta e este iPhone já têm tarefas")}
      </Text>
      <Text style={[styles.offerLead, { color: colors.text2 }]}>{offer.account.empty
        ? t("Esta conta ainda está vazia. Tudo o que você fez no espaço local pode ir para ela e passar a sincronizar.")
        : t("Nada se perde. Escolha se o espaço local continua à parte ou se junta à conta.")}</Text>
      <View style={styles.compare}>
        <SpaceCard icon="iphone" name={t("Espaço local")} where={t("Neste iPhone")} counts={offer.local} />
        <SpaceCard icon="globe" name={host} where={offer.account.empty ? t("Conta nova") : email.trim()} counts={offer.account} empty={offer.account.empty} accent />
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("O que fazer com o espaço local")} style={styles.choices}>
        {offer.account.empty ? <>
          <Choice selected={bringing} onPress={() => setBringing(true)} label={t("Levar minhas tarefas")}
            hint={t("Projetos, etiquetas e histórico vão para a conta. O espaço local fica vazio: nada fica duplicado.")} />
          <Choice selected={!bringing} onPress={() => setBringing(false)} label={t("Começar com a conta vazia")}
            hint={t("O espaço local continua aqui, separado.")} />
        </> : <>
          <Choice selected={!bringing} onPress={() => setBringing(false)} label={t("Manter separados")}
            hint={t("A conta abre como outro espaço. Troque entre os dois em Espaço de trabalho, quando quiser.")} />
          <Choice selected={bringing} onPress={() => setBringing(true)} label={t("Juntar na conta")}
            hint={t("As tarefas locais entram na conta, sem apagar nada do servidor. O espaço local fica vazio.")} />
        </>}
      </View>
      {!!failure && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{failure}</Text>}
      <Primary busy={busy} disabled={false} onPress={() => void decide()} label={busy ? t("Levando…") : !bringing ? t("Abrir {0}", [host])
        : bringLabel(offer.account.empty, offer.local.tasks)} />
      {offer.account.empty && bringing && <Text style={[styles.hint, styles.offerFoot, { color: colors.text2 }]}>
        {t("Dá para desfazer: exporte um backup da conta e restaure no espaço local.")}</Text>}
    </ScrollView>
  );
}

function SpaceCard({ icon, name, where, counts, empty, accent }: {
  icon: "iphone" | "globe"; name: string; where: string; counts: SpaceCounts; empty?: boolean; accent?: boolean;
}) {
  const t = useT();
  const colors = useColors();
  return (
    <View style={[styles.space, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={styles.spaceHead}>
        <SymbolView name={icon} size={16} tintColor={accent ? colors.accentText : colors.text2} />
        <Text numberOfLines={1} style={[styles.spaceName, { color: colors.text }]}>{name}</Text>
      </View>
      <Text numberOfLines={1} style={[styles.spaceWhere, { color: colors.text2 }]}>{where}</Text>
      <View style={styles.spaceCounts}>
        <View><Text style={[styles.spaceCount, { color: colors.text }]}>{counts.tasks}</Text>
          <Text style={[styles.spaceWhere, { color: colors.text2 }]}>{countWord("tasks", counts.tasks, empty)}</Text></View>
        {!empty && <View><Text style={[styles.spaceCount, { color: colors.text }]}>{counts.projects}</Text>
          <Text style={[styles.spaceWhere, { color: colors.text2 }]}>{countWord("projects", counts.projects)}</Text></View>}
      </View>
    </View>
  );
}

function Choice({ selected, onPress, label, hint }: { selected: boolean; onPress: () => void; label: string; hint: string }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }}
      style={[styles.choice, { backgroundColor: colors.surface, borderColor: selected ? colors.accent : colors.line, borderWidth: selected ? 2 : 1 }]}>
      <View style={[styles.radio, { borderColor: selected ? colors.accent : colors.line }]}>
        {selected && <View style={[styles.radioDot, { backgroundColor: colors.accent }]} />}
      </View>
      <View style={styles.choiceText}>
        <Text style={[styles.choiceLabel, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.hint, { color: colors.text2 }]}>{hint}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  connect: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32, gap: 16 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  close: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  headTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  title: { fontFamily: fonts.title, fontSize: 27, lineHeight: 32 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  error: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  offerFoot: { textAlign: "center" },
  offerLead: { fontFamily: fonts.text, fontSize: 15, lineHeight: 22 },
  compare: { flexDirection: "row", gap: 10 },
  space: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 14, padding: 12, gap: 6 },
  spaceHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  spaceName: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
  spaceWhere: { fontFamily: fonts.text, fontSize: 12, lineHeight: 16 },
  spaceCounts: { flexDirection: "row", gap: 16, paddingTop: 2 },
  spaceCount: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28 },
  choices: { gap: 10 },
  choice: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 14, padding: 14 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  choiceText: { flex: 1, gap: 4 },
  choiceLabel: { fontFamily: fonts.semibold, fontSize: 16 },
});
