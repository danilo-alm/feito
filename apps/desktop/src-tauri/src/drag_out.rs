//! Arrasta um anexo para outro app como arquivo. Pela WebView, o outro app recebe só a URL da imagem,
//! que chats colam como texto; aqui o sistema recebe o arquivo, com o nome original.

use std::{fs, io::Write, path::PathBuf};

use percent_encoding::percent_decode_str;
use tauri::{ipc::Request, AppHandle, Manager, WebviewWindow};

use crate::{download::file_name, server::raw_body};

const DRAG_ERROR: &str = "Não foi possível arrastar o arquivo.";
/// Imagem do arrasto de arquivos sem miniatura.
const FILE_PREVIEW: &[u8] = include_bytes!("../icons/32x32.png");

fn drag_directory(app: &AppHandle) -> Result<PathBuf, &'static str> {
    app.path()
        .app_cache_dir()
        .map(|directory| directory.join("drag"))
        .map_err(|_| DRAG_ERROR)
}

/// Apaga as cópias de arrastos anteriores. O app que recebeu o arquivo já o leu ao soltá-lo.
pub fn clear(app: &AppHandle) {
    if let Ok(directory) = drag_directory(app) {
        let _ = fs::remove_dir_all(directory);
    }
}

/// O corpo traz a miniatura, com `x-preview-length` bytes, seguida do arquivo.
/// Responde quando o arrasto termina, solto ou cancelado.
#[tauri::command]
pub async fn drag_attachment(
    app: AppHandle,
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    let name = header("x-file-name")
        .and_then(|name| percent_decode_str(name).decode_utf8().ok())
        .ok_or(DRAG_ERROR)?
        .into_owned();
    let preview_length = header("x-preview-length")
        .and_then(|length| length.parse::<usize>().ok())
        .ok_or(DRAG_ERROR)?;
    let mut contents = raw_body(request.body()).ok_or(DRAG_ERROR)?;
    if preview_length > contents.len() {
        return Err(DRAG_ERROR.into());
    }
    let file = contents.split_off(preview_length);
    let preview = if contents.is_empty() {
        FILE_PREVIEW.to_vec()
    } else {
        contents
    };

    let directory = drag_directory(&app)?;
    let path = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || -> Result<PathBuf, &'static str> {
            clear(&app);
            fs::create_dir_all(&directory).map_err(|_| DRAG_ERROR)?;
            // Uma pasta por arrasto mantém o nome original sem colidir com outro arquivo.
            let folder = tempfile::Builder::new()
                .tempdir_in(&directory)
                .map_err(|_| DRAG_ERROR)?
                .keep();
            let path = folder.join(file_name(&name));
            fs::File::create(&path)
                .and_then(|mut target| target.write_all(&file))
                .map_err(|_| DRAG_ERROR)?;
            Ok(path)
        }
    })
    .await
    .map_err(|_| DRAG_ERROR)??;

    start(window, path, preview).await
}

#[cfg(target_os = "macos")]
async fn start(window: WebviewWindow, path: PathBuf, preview: Vec<u8>) -> Result<(), String> {
    let (done, ended) = tokio::sync::oneshot::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            if let Ok(ns_window) = target.ns_window() {
                // Sem arrasto, `done` é descartado e a espera termina com erro.
                macos::start(ns_window, &path, &preview, done);
            }
        })
        .map_err(|_| DRAG_ERROR)?;
    ended.await.map_err(|_| DRAG_ERROR.into())
}

/// No Windows e no Linux, a WebView já entrega a foto como arquivo.
#[cfg(not(target_os = "macos"))]
async fn start(_window: WebviewWindow, _path: PathBuf, _preview: Vec<u8>) -> Result<(), String> {
    Err(DRAG_ERROR.into())
}

#[cfg(target_os = "macos")]
mod macos {
    use std::{cell::RefCell, ffi::c_void, path::Path};

    use objc2::{
        define_class, msg_send,
        rc::Retained,
        runtime::{NSObject, NSObjectProtocol, ProtocolObject},
        AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly,
    };
    use objc2_app_kit::{
        NSApplication, NSDragOperation, NSDraggingContext, NSDraggingItem, NSDraggingSession,
        NSDraggingSource, NSEvent, NSEventModifierFlags, NSEventType, NSImage, NSWindow,
    };
    use objc2_foundation::{NSArray, NSData, NSPoint, NSRect, NSSize, NSString, NSURL};
    use tokio::sync::oneshot::Sender;

    /// Lado maior da imagem que acompanha o cursor, em pontos.
    const PREVIEW_SIZE: f64 = 128.0;

    thread_local! {
        /// A origem precisa viver até o fim do arrasto.
        static SOURCE: RefCell<Option<Retained<Source>>> = const { RefCell::new(None) };
    }

    struct Ivars {
        done: RefCell<Option<Sender<()>>>,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "FeitoAttachmentDragSource"]
        #[ivars = Ivars]
        struct Source;

        unsafe impl NSObjectProtocol for Source {}

        unsafe impl NSDraggingSource for Source {
            #[unsafe(method(draggingSession:sourceOperationMaskForDraggingContext:))]
            fn operation_mask(
                &self,
                _session: &NSDraggingSession,
                _context: NSDraggingContext,
            ) -> NSDragOperation {
                NSDragOperation::Copy
            }

            #[unsafe(method(draggingSession:endedAtPoint:operation:))]
            fn ended(
                &self,
                _session: &NSDraggingSession,
                _point: NSPoint,
                _operation: NSDragOperation,
            ) {
                if let Some(done) = self.ivars().done.take() {
                    let _ = done.send(());
                }
                SOURCE.with(|source| source.take());
            }
        }
    );

    pub fn start(ns_window: *mut c_void, path: &Path, preview: &[u8], done: Sender<()>) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        // Soltar o botão antes de o arquivo ficar pronto cancela o arrasto.
        if NSEvent::pressedMouseButtons() & 1 == 0 {
            return;
        }
        // Tauri entrega a janela viva, e esta função roda na thread principal.
        let window = unsafe { &*ns_window.cast::<NSWindow>() };
        let Some(view) = window.contentView() else {
            return;
        };
        let Some(image) = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(preview))
        else {
            return;
        };
        let NSSize { width, height } = image.size();
        if width <= 0.0 || height <= 0.0 {
            return;
        }
        let scale = (PREVIEW_SIZE / width.max(height)).min(1.0);
        let size = NSSize::new(width * scale, height * scale);
        let location = window.mouseLocationOutsideOfEventStream();
        let point = view.convertPoint_fromView(location, None);
        let frame = NSRect::new(
            NSPoint::new(point.x - size.width / 2.0, point.y - size.height / 2.0),
            size,
        );
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let item = NSDraggingItem::initWithPasteboardWriter(
            NSDraggingItem::alloc(),
            &ProtocolObject::from_retained(url),
        );
        unsafe { item.setDraggingFrame_contents(frame, Some(&image)) };
        let timestamp = NSApplication::sharedApplication(mtm)
            .currentEvent()
            .map_or(0.0, |event| event.timestamp());
        let Some(event) = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            NSEventType::LeftMouseDragged,
            location,
            NSEventModifierFlags::empty(),
            timestamp,
            window.windowNumber(),
            None,
            0,
            1,
            1.0,
        ) else {
            return;
        };
        let source = Source::alloc(mtm).set_ivars(Ivars {
            done: RefCell::new(Some(done)),
        });
        let source: Retained<Source> = unsafe { msg_send![super(source), init] };
        view.beginDraggingSessionWithItems_event_source(
            &NSArray::from_retained_slice(&[item]),
            &event,
            ProtocolObject::from_ref(&*source),
        );
        SOURCE.with(|slot| slot.replace(Some(source)));
    }
}
