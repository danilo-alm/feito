internal import ExpoModulesCore
import QuickLook
import UIKit

public final class FeitoAttachmentPreviewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FeitoAttachmentPreview")

    AsyncFunction("open") { (uri: String, promise: Promise) in
      let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      guard let cache, let url = URL(string: uri), url.isFileURL,
            url.resolvingSymlinksInPath().path.hasPrefix(cache.resolvingSymlinksInPath().path + "/"),
            FileManager.default.fileExists(atPath: url.path),
            let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("PREVIEW_UNAVAILABLE", "Não foi possível abrir o anexo.")
        return
      }

      if QLPreviewController.canPreview(url as NSURL) {
        let preview = AttachmentPreview(item: url as NSURL, promise: promise)
        presenter.present(preview, animated: true)
      } else {
        let openWith = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        openWith.popoverPresentationController?.sourceView = presenter.view
        openWith.completionWithItemsHandler = { _, _, _, error in
          if let error { promise.reject(error) }
          else { promise.resolve() }
        }
        presenter.present(openWith, animated: true)
      }
    }.runOnQueue(.main)
  }
}

private final class AttachmentPreview: QLPreviewController, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  private let item: NSURL
  private let promise: Promise

  init(item: NSURL, promise: Promise) {
    self.item = item
    self.promise = promise
    super.init(nibName: nil, bundle: nil)
    dataSource = self
    delegate = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Use init(item:promise:)") }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
    item
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    promise.resolve()
  }
}
