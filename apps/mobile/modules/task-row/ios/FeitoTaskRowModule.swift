import ExpoModulesCore
import UIKit

public final class FeitoTaskRowModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FeitoTaskRow")

    View(TaskRowView.self) {
      Events("onMenuAction", "onDragBegin", "onDragMove", "onDragEnd")

      Prop("menu") { (view: TaskRowView, menu: [[String: Any]]) in
        view.menu = menu
      }
      Prop("dragEnabled") { (view: TaskRowView, enabled: Bool) in
        view.drag.isEnabled = enabled
      }
    }
  }
}

/**
 * A task row with the system's context menu and drag together, as rows are in Files: holding lifts the row
 * and opens the menu, and moving the finger, before or after the menu opens, closes it and drags the row.
 * The drag's position goes to JavaScript, which decides where the task would land and moves it.
 */
final class TaskRowView: ExpoView, UIContextMenuInteractionDelegate, UIDragInteractionDelegate {
  let onMenuAction = EventDispatcher()
  let onDragBegin = EventDispatcher()
  let onDragMove = EventDispatcher()
  let onDragEnd = EventDispatcher()

  /// Each item: `id`, `title`, `image` (an SF Symbol), `destructive`, `checked`, and `children` for a submenu,
  /// or `inline` with `children` for a section of the menu.
  var menu: [[String: Any]] = []
  lazy var drag: UIDragInteraction = {
    let interaction = UIDragInteraction(delegate: self)
    // Off by default on the iPhone.
    interaction.isEnabled = false
    return interaction
  }()
  private let drop = DropTarget()
  private var last: CGPoint = .zero

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
    addInteraction(drag)
  }

  // MARK: Menu

  private func element(_ item: [String: Any]) -> UIMenuElement {
    let title = item["title"] as? String ?? ""
    let image = (item["image"] as? String).flatMap { UIImage(systemName: $0) }
    if let children = item["children"] as? [[String: Any]] {
      let inline = item["inline"] as? Bool ?? false
      return UIMenu(title: inline ? "" : title, image: image, options: inline ? .displayInline : [], children: children.map(element))
    }
    let id = item["id"] as? String ?? ""
    let action = UIAction(title: title, image: image) { [weak self] _ in self?.onMenuAction(["id": id]) }
    if item["destructive"] as? Bool == true { action.attributes.insert(.destructive) }
    if item["checked"] as? Bool == true { action.state = .on }
    return action
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
    guard !menu.isEmpty else { return nil }
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      UIMenu(children: self?.menu.map { self!.element($0) } ?? [])
    }
  }

  private func parameters() -> UIPreviewParameters {
    let parameters = UIPreviewParameters()
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: 12)
    return parameters
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
                              highlightPreviewForItemWithIdentifier identifier: NSCopying) -> UITargetedPreview? {
    UITargetedPreview(view: self, parameters: parameters())
  }

  // MARK: Drag

  private func point(_ session: UIDragSession) -> [String: Any] {
    // Window coordinates, as `measureInWindow` gives them in JavaScript.
    let location = window.map { session.location(in: $0) } ?? session.location(in: self)
    last = location
    return ["x": Double(location.x), "y": Double(location.y)]
  }

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    let item = UIDragItem(itemProvider: NSItemProvider())
    item.localObject = self
    return [item]
  }

  func dragInteraction(_ interaction: UIDragInteraction, previewForLifting item: UIDragItem, session: UIDragSession) -> UITargetedDragPreview? {
    let parameters = UIDragPreviewParameters()
    parameters.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: 12)
    return UITargetedDragPreview(view: self, parameters: parameters)
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession) -> Bool {
    true
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: UIDragSession) {
    // The whole window takes the drop, so letting go anywhere ends the drag there rather than flying back.
    window?.addInteraction(drop.interaction)
    onDragBegin(point(session))
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionDidMove session: UIDragSession) {
    onDragMove(point(session))
  }

  func dragInteraction(_ interaction: UIDragInteraction, session: UIDragSession, didEndWith operation: UIDropOperation) {
    drop.interaction.view?.removeInteraction(drop.interaction)
    onDragEnd(["x": Double(last.x), "y": Double(last.y), "dropped": operation == .move])
  }
}

/// Accepts the rows dragged inside the app, wherever they are let go.
final class DropTarget: NSObject, UIDropInteractionDelegate {
  lazy var interaction = UIDropInteraction(delegate: self)

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.localDragSession?.items.first?.localObject is TaskRowView
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    UIDropProposal(operation: .move)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {}
}
