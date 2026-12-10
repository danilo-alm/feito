//! Lado dos botões da janela no Linux. O GTK expõe em `gtk-decoration-layout` a escolha do sistema
//! (no GNOME, `org.gnome.desktop.wm.preferences button-layout`), como `close,minimize:maximize`.
//! A faixa do app lê o valor inicial antes de desenhar e acompanha as mudanças pelo evento.

use gtk::prelude::*;
use tauri::{Emitter, WebviewWindow};

pub const EVENT: &str = "window-button-layout";

pub fn current() -> Option<String> {
    gtk::Settings::default()?
        .gtk_decoration_layout()
        .map(|layout| layout.to_string())
}

/// Script que entrega o valor inicial à página antes do primeiro desenho.
pub fn initialization_script() -> String {
    let layout = serde_json::to_string(&current()).unwrap_or_else(|_| "null".into());
    format!("window.__FEITO_BUTTON_LAYOUT__ = {layout};")
}

pub fn watch(window: &WebviewWindow) {
    let Some(settings) = gtk::Settings::default() else {
        return;
    };
    let window = window.clone();
    settings.connect_gtk_decoration_layout_notify(move |settings| {
        let layout = settings
            .gtk_decoration_layout()
            .map(|layout| layout.to_string());
        let _ = window.emit(EVENT, layout);
    });
}
