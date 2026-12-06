#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn setup(_: &tauri::AppHandle) {}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
#[tauri::command]
pub fn update_focus_tray() {}

#[cfg(any(target_os = "macos", target_os = "linux"))]
pub use supported::setup;

#[cfg(any(target_os = "macos", target_os = "linux"))]
#[tauri::command]
pub fn update_focus_tray(
    state: tauri::State<'_, supported::TrayUpdates>,
    presentation: Option<supported::Presentation>,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if presentation
        .as_ref()
        .is_some_and(|value| value.glyphs.len() != macos::GLYPH_BYTES)
    {
        return Err("Invalid timer glyphs".into());
    }
    state.send(presentation).map_err(|error| error.to_string())
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod supported {
    use serde::Deserialize;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{tray::TrayIconBuilder, AppHandle, Manager};
    use tokio::sync::watch;

    const TRAY_ID: &str = "focus";

    #[derive(Deserialize)]
    #[serde(tag = "mode", rename_all = "camelCase")]
    enum Clock {
        Idle { millis: u64 },
        Running { millis: u64 },
        Paused { millis: u64 },
        Waiting { millis: u64 },
    }

    impl Clock {
        fn display(&self, now: u64) -> (String, bool) {
            let (millis, waiting) = match *self {
                Self::Idle { millis } | Self::Paused { millis } => (millis, false),
                Self::Running { millis } if now < millis => (millis - now, false),
                Self::Running { millis } | Self::Waiting { millis } => {
                    (now.saturating_sub(millis), true)
                }
            };
            let seconds = millis / 1000;
            let prefix = if waiting { "+" } else { "" };
            (
                format!("{prefix}{:02}:{:02}", seconds / 60, seconds % 60),
                waiting,
            )
        }

        fn ticks(&self) -> bool {
            matches!(self, Self::Running { .. } | Self::Waiting { .. })
        }
    }

    #[derive(Deserialize)]
    pub struct Presentation {
        clock: Clock,
        tooltip: String,
        overtime_tooltip: Option<String>,
        #[cfg(target_os = "macos")]
        pub(super) glyphs: Vec<u8>,
    }

    pub type TrayUpdates = watch::Sender<Option<Presentation>>;

    pub fn setup(app: &AppHandle) {
        let (updates, receiver) = watch::channel(None);
        app.manage(updates);
        tauri::async_runtime::spawn(present(app.clone(), receiver));
    }

    async fn present(app: AppHandle, mut updates: watch::Receiver<Option<Presentation>>) {
        let mut previous = None;
        loop {
            // A watch channel coalesces updates when the window changes workspaces.
            let (frame, ticks) = {
                let presentation = updates.borrow_and_update();
                let frame = presentation.as_ref().map(|value| {
                    let now = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default();
                    let (text, waiting) = value.clock.display(now.as_millis() as u64);
                    let tooltip = if waiting {
                        value.overtime_tooltip.as_ref().unwrap_or(&value.tooltip)
                    } else {
                        &value.tooltip
                    };
                    #[cfg(target_os = "macos")]
                    let glyphs = value.glyphs.clone();
                    Frame {
                        text,
                        tooltip: tooltip.clone(),
                        #[cfg(target_os = "macos")]
                        glyphs,
                    }
                });
                (
                    frame,
                    presentation
                        .as_ref()
                        .is_some_and(|value| value.clock.ticks()),
                )
            };
            if frame != previous {
                let result = match frame.as_ref() {
                    Some(frame) => show_frame(&app, frame, previous.as_ref()),
                    None => match hide_tray(&app, &mut updates).await {
                        Ok(false) => continue,
                        Ok(true) => {
                            previous = None;
                            continue;
                        }
                        Err(error) => Err(error),
                    },
                };
                if let Err(error) = result {
                    eprintln!("Falha ao atualizar o Pomodoro na barra: {error}");
                }
                previous = frame;
            }
            let changed = if ticks {
                tokio::time::timeout(Duration::from_millis(200), updates.changed())
                    .await
                    .ok()
            } else {
                Some(updates.changed().await)
            };
            if changed.is_some_and(|result| result.is_err()) {
                break;
            }
        }
    }

    #[derive(PartialEq, Eq)]
    struct Frame {
        text: String,
        tooltip: String,
        #[cfg(target_os = "macos")]
        glyphs: Vec<u8>,
    }

    async fn hide_tray(
        app: &AppHandle,
        updates: &mut watch::Receiver<Option<Presentation>>,
    ) -> tauri::Result<bool> {
        let Some(tray) = app.tray_by_id(TRAY_ID) else {
            return Ok(true);
        };
        #[cfg(target_os = "macos")]
        if super::macos::fade_tray(&tray, 0.0)?
            && wait_for_reappearance(updates, super::macos::FADE_DURATION).await
        {
            super::macos::fade_tray(&tray, 1.0)?;
            return Ok(false);
        }
        #[cfg(target_os = "linux")]
        let _ = updates;
        tray.set_visible(false)?;
        Ok(true)
    }

    #[cfg(target_os = "macos")]
    async fn wait_for_reappearance<T>(
        updates: &mut watch::Receiver<Option<T>>,
        duration: Duration,
    ) -> bool {
        matches!(
            tokio::time::timeout(duration, updates.wait_for(Option::is_some)).await,
            Ok(Ok(_))
        )
    }

    fn show_frame(app: &AppHandle, frame: &Frame, previous: Option<&Frame>) -> tauri::Result<()> {
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            #[cfg(target_os = "macos")]
            tray.set_icon_templated(Some(super::macos::timer_image(&frame.text, &frame.glyphs)))?;
            #[cfg(target_os = "linux")]
            tray.set_title(Some(&frame.text))?;
            if previous.is_none_or(|old| old.tooltip != frame.tooltip) {
                tray.set_tooltip(Some(&frame.tooltip))?;
            }
            return if previous.is_none() {
                tray.set_visible(true)
            } else {
                Ok(())
            };
        }

        let builder = TrayIconBuilder::with_id(TRAY_ID).tooltip(&frame.tooltip);
        #[cfg(target_os = "macos")]
        let builder = super::macos::configure(builder)
            .icon_templated(super::macos::timer_image(&frame.text, &frame.glyphs));
        #[cfg(target_os = "linux")]
        let builder = {
            let builder = builder
                .title(&frame.text)
                .menu(&tauri::menu::Menu::new(app)?);
            match app.default_window_icon() {
                Some(icon) => builder.icon(icon.clone()),
                None => builder,
            }
        };
        builder.build(app)?;
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::Clock;

        #[test]
        fn clock_counts_down_and_then_shows_overtime() {
            let clock = Clock::Running { millis: 100_000 };
            assert_eq!(clock.display(30_000), ("01:10".into(), false));
            assert_eq!(clock.display(100_000), ("+00:00".into(), true));
            assert_eq!(clock.display(105_000), ("+00:05".into(), true));
        }

        #[test]
        fn paused_clock_shows_remaining_time_and_waiting_clock_shows_overtime() {
            assert_eq!(
                Clock::Paused { millis: 6000 }.display(99_000),
                ("00:06".into(), false)
            );
            assert_eq!(
                Clock::Waiting { millis: 95_000 }.display(99_000),
                ("+00:04".into(), true)
            );
        }

        #[test]
        fn idle_clock_shows_the_next_focus_duration_without_ticking() {
            let clock = Clock::Idle { millis: 1_800_000 };
            assert_eq!(clock.display(0), ("30:00".into(), false));
            assert_eq!(clock.display(99_000), ("30:00".into(), false));
            assert!(!clock.ticks());
        }

        #[cfg(target_os = "macos")]
        #[test]
        fn reappearing_timer_cancels_the_hide() {
            use super::wait_for_reappearance;
            use std::time::Duration;
            use tokio::sync::watch;

            tauri::async_runtime::block_on(async {
                let (sender, mut updates) = watch::channel(None);
                sender.send(Some(())).unwrap();
                assert!(wait_for_reappearance(&mut updates, Duration::ZERO).await);

                sender.send(None).unwrap();
                assert!(!wait_for_reappearance(&mut updates, Duration::ZERO).await);
            });
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSAnimatablePropertyContainer, NSAnimationContext, NSWorkspace};
    use std::time::Duration;
    use tauri::{
        image::Image,
        tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
        Emitter, Wry,
    };

    // Matches the glyph strip drawn by the WebView with the system font at 2×.
    const GLYPHS: &[u8] = b"0123456789:+";
    const CELL_WIDTH: usize = 18;
    const HEIGHT: usize = 44;
    pub const GLYPH_BYTES: usize = GLYPHS.len() * CELL_WIDTH * HEIGHT;
    pub const FADE_DURATION: Duration = Duration::from_millis(120);

    pub fn fade_tray(tray: &TrayIcon, alpha: f64) -> tauri::Result<bool> {
        tray.with_inner_tray_icon(move |inner| {
            let mtm = MainThreadMarker::new().expect("the tray callback runs on the main thread");
            let Some(button) = inner.ns_status_item().and_then(|item| item.button(mtm)) else {
                return false;
            };
            if NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion() {
                button.setAlphaValue(alpha);
                return false;
            }
            NSAnimationContext::beginGrouping();
            NSAnimationContext::currentContext().setDuration(FADE_DURATION.as_secs_f64());
            button.animator().setAlphaValue(alpha);
            NSAnimationContext::endGrouping();
            true
        })
    }

    pub fn configure(builder: TrayIconBuilder<Wry>) -> TrayIconBuilder<Wry> {
        builder
            .autosave_name("app.feito.desktop.focus")
            .show_menu_on_left_click(false)
            .show_menu_on_right_click(false)
            .on_tray_icon_event(|tray, event| {
                let TrayIconEvent::Click {
                    button,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                else {
                    return;
                };
                let action = match button {
                    MouseButton::Left => "toggle",
                    MouseButton::Right => "next",
                    _ => return,
                };
                let _ = tray
                    .app_handle()
                    .emit_to("main", "focus-tray-action", action);
            })
    }

    pub fn timer_image(text: &str, glyphs: &[u8]) -> Image<'static> {
        const INSET: usize = 10;
        const RADIUS: f32 = 10.0;
        let width = text.bytes().map(glyph_width).sum::<usize>() + 2 * INSET;
        let mut rgba = vec![0; width * HEIGHT * 4];
        for y in 0..HEIGHT {
            for x in 0..width {
                let dx = RADIUS - ((x as f32 + 0.5).min(width as f32 - x as f32 - 0.5) - 1.5);
                let dy = RADIUS - ((y as f32 + 0.5).min(HEIGHT as f32 - y as f32 - 0.5) - 4.5);
                let distance = dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - RADIUS;
                rgba[(y * width + x) * 4 + 3] =
                    ((1.25 - distance.abs()).clamp(0.0, 1.0) * 255.0) as u8;
            }
        }
        let mut left = INSET;
        for ch in text.bytes() {
            let glyph = GLYPHS
                .iter()
                .position(|&candidate| candidate == ch)
                .unwrap();
            let advance = glyph_width(ch);
            let offset = glyph * CELL_WIDTH * HEIGHT + (CELL_WIDTH - advance) / 2;
            for y in 0..HEIGHT {
                for x in 0..advance {
                    let alpha = glyphs[offset + y * CELL_WIDTH + x];
                    let pixel = &mut rgba[(y * width + left + x) * 4 + 3];
                    *pixel = (*pixel).max(alpha);
                }
            }
            left += advance;
        }
        Image::new_owned(rgba, width as u32, HEIGHT as u32)
    }

    fn glyph_width(ch: u8) -> usize {
        if ch == b':' {
            8
        } else {
            CELL_WIDTH
        }
    }
}
