use block2::RcBlock;
use objc2::{rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSEvent, NSEventMask, NSEventPhase, NSWindow};
use std::{cell::RefCell, ptr::NonNull};
use tauri::{WebviewWindow, WindowEvent};

thread_local! {
    static SCROLL_MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

pub fn listen(window: &WebviewWindow) -> tauri::Result<()> {
    // Called during setup on the main thread, with the window alive.
    let window_number = unsafe { &*window.ns_window()?.cast::<NSWindow>() }.windowNumber();
    let webview = window.clone();
    let on_scroll = RcBlock::new(move |event: NonNull<NSEvent>| {
        // AppKit keeps the passed event alive for this callback.
        let scroll = unsafe { event.as_ref() };
        if scroll.windowNumber() == window_number && scroll.phase() == NSEventPhase::Began {
            // Notify the page before AppKit delivers the wheel event to the WebView.
            let _ = webview.eval("window.dispatchEvent(new Event('feito:history-swipe-start'))");
        }
        event.as_ptr()
    });
    // The callback returns the original event so regular scrolling stays with AppKit and WebKit.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel, &on_scroll)
    };
    SCROLL_MONITOR.with(|slot| slot.replace(monitor));
    window.on_window_event(|event| {
        if matches!(event, WindowEvent::Destroyed) {
            if let Some(monitor) = SCROLL_MONITOR.with(|slot| slot.take()) {
                // Remove the registered AppKit monitor on the window's event thread.
                unsafe { NSEvent::removeMonitor(&monitor) };
            }
        }
    });
    Ok(())
}
