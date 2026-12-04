"use client";

import { useId, useRef, useState } from "react";
import { attachmentFileName, formatDuration, type PendingFile } from "../client/attachments";
import { useAudioRecorder, type RecorderFailure } from "../client/audio-recorder";
import { intlLocale } from "../client/locale";
import { AudioPlayer } from "./audio-player";
import { IconCheck, IconChevronDown, IconMic, IconMicOff, IconPause, IconPlay, IconX } from "./icons";
import { useT } from "./language";
import { Dialog, Popover } from "./ui";

type RecorderProps = { maxBytes: number; onClose: () => void; onRecorded: (file: PendingFile) => void; onPickFile: () => void };

/** Escolhe o microfone, grava, ouve e anexa. Clicar fora ou apertar Esc não descarta uma gravação. */
export function AudioRecorderDialog({ open, onClose, ...props }: RecorderProps & { open: boolean }) {
  const t = useT();
  const [holding, setHolding] = useState(false);
  const close = () => { setHolding(false); onClose(); };
  return (
    <Dialog open={open} onClose={() => { if (!holding) close(); }} title={t("Gravar áudio")} hideHeader width={360}>
      {open && <Recorder {...props} onClose={close} onHold={setHolding} />}
    </Dialog>
  );
}

function Recorder({ maxBytes, onClose, onRecorded, onPickFile, onHold }: RecorderProps & { onHold: (holding: boolean) => void }) {
  const t = useT();
  const recorder = useAudioRecorder(maxBytes);
  const { phase, recording, levels } = recorder;
  const [name, setName] = useState("");
  const [choosing, setChoosing] = useState(false);
  const choice = useRef<HTMLButtonElement>(null);
  const label = useId();
  const device = recorder.devices.find(({ id }) => id === recorder.deviceId);
  const deviceName = device ? device.label || t("Microfone") : t("Padrão do sistema");
  const defaultName = () => t("Gravação de {0}", [new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date())]);

  const start = () => {
    setName(defaultName());
    onHold(true);
    recorder.start();
  };
  const restart = () => { onHold(false); recorder.restart(); };
  const attach = () => {
    if (!recording) return;
    const file = new File([recording.blob], attachmentFileName(`${name.trim() || defaultName()}.${recording.extension}`), { type: recording.blob.type });
    onRecorded({ id: crypto.randomUUID(), file, durationMs: recording.durationMs });
    onClose();
  };

  if (phase === "recording" || phase === "paused") {
    return (
      <div className="rec">
        <div className="rec-h">
          <span className={`rec-dot${phase === "paused" ? " off" : ""}`} aria-hidden="true" />
          <h2>{phase === "paused" ? t("Gravação pausada") : t("Gravando")}</h2>
          <span className="rec-device">{deviceName}</span>
        </div>
        <span className="rec-time" role="timer" aria-label={t("Tempo gravado")}>{formatDuration(recorder.elapsed)}</span>
        <div className="rec-wave" aria-hidden="true">
          {levels.map((level, index) => <i key={index} style={{ height: `${Math.max(4, level * 100)}%` }} />)}
        </div>
        <div className="rec-actions">
          {phase === "paused"
            ? <button type="button" className="btn" onClick={recorder.resume}><IconPlay />{t("Continuar")}</button>
            : <button type="button" className="btn" onClick={recorder.pause}><IconPause />{t("Pausar")}</button>}
          <button type="button" className="btn rec-stop" data-autofocus onClick={recorder.stop}><span aria-hidden="true" />{t("Parar")}</button>
        </div>
        <button type="button" className="btn ghost rec-discard" onClick={onClose}>{t("Descartar gravação")}</button>
      </div>
    );
  }

  const header = (title: string, closeLabel = t("Fechar")) => (
    <div className="rec-h">
      <h2>{title}</h2>
      <button type="button" className="icon-btn" aria-label={closeLabel} onClick={onClose}><IconX /></button>
    </div>
  );

  if (phase === "review" && recording) {
    return (
      <form className="rec" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); attach(); }}>
        {header(t("Áudio gravado"), t("Descartar e fechar"))}
        <AudioPlayer content={recording} durationMs={recording.durationMs} label={t("gravação")} />
        <label className="rec-field">{t("Nome")}
          <input className="input" value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="rec-actions">
          <button type="button" className="btn" onClick={restart}>{t("Gravar de novo")}</button>
          <button type="submit" className="btn primary">{t("Anexar áudio")}</button>
        </div>
      </form>
    );
  }

  if (phase !== "starting" && phase !== "ready" && phase !== "review") {
    const messages: Record<RecorderFailure, [string, string]> = {
      blocked: [t("O Feito não tem acesso ao microfone"), t("Permita o microfone nas configurações do navegador ou do sistema e tente de novo.")],
      missing: [t("Nenhum microfone encontrado"), t("Conecte um microfone e tente de novo.")],
      busy: [t("Não foi possível usar o microfone"), t("Outro aplicativo pode estar usando o microfone. Feche-o e tente de novo.")],
      unsupported: [t("Não dá para gravar áudio aqui"), t("Grave em outro aplicativo e envie o arquivo.")],
    };
    const [title, detail] = messages[phase];
    return (
      <div className="rec">
        {header(t("Gravar áudio"))}
        <div className="rec-failure" role="alert"><IconMicOff /><div><strong>{title}</strong><span>{detail}</span></div></div>
        <div className="rec-actions">
          <button type="button" className="btn" onClick={() => { onClose(); onPickFile(); }}>{t("Enviar um arquivo")}</button>
          {phase !== "unsupported" && <button type="button" className="btn primary" onClick={restart}>{t("Tentar de novo")}</button>}
        </div>
      </div>
    );
  }

  const options = [{ id: "", label: t("Padrão do sistema") }, ...recorder.devices.map((item) => ({ ...item, label: item.label || t("Microfone") }))];
  const closeChoice = () => { choice.current?.focus(); setChoosing(false); };
  return (
    <div className="rec">
      {header(t("Gravar áudio"))}
      <div className="rec-field">
        <span id={label}>{t("Microfone")}</span>
        <button type="button" ref={choice} className="input rec-choice" aria-haspopup="listbox" aria-expanded={choosing}
          aria-labelledby={`${label} ${label}-value`} onClick={() => setChoosing((value) => !value)}>
          <IconMic /><span id={`${label}-value`}>{deviceName}</span><IconChevronDown />
        </button>
        <Popover anchor={choice.current} open={choosing} onClose={closeChoice} label={t("Microfone")} width={320}>
          <div className="menu" role="listbox" aria-label={t("Microfone")}>
            {options.map((option) => (
              <button key={option.id} type="button" role="option" aria-selected={option.id === recorder.deviceId} className="mi"
                data-autofocus={option.id === recorder.deviceId || undefined}
                onClick={() => { closeChoice(); recorder.selectDevice(option.id); }}>
                <span style={{ flex: 1 }}>{option.label}</span>
                {option.id === recorder.deviceId && <IconCheck />}
              </button>
            ))}
          </div>
        </Popover>
      </div>
      <div className="rec-test">
        <div className="rec-level" aria-hidden="true"><i style={{ transform: `scaleX(${levels.at(-1) ?? 0})` }} /></div>
        <p className="hint">{phase === "starting" ? t("Abrindo o microfone…") : t("Fale algo para testar o nível. O microfone escolhido fica salvo neste aparelho.")}</p>
      </div>
      <button type="button" className="btn primary rec-start" data-autofocus disabled={phase !== "ready"} onClick={start}>
        <span aria-hidden="true" />{t("Começar a gravar")}
      </button>
    </div>
  );
}
