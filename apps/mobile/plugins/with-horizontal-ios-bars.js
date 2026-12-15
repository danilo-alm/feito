const { CodeGenerator, withAppDelegate } = require("expo/config-plugins");

module.exports = function withHorizontalIosBars(config) {
  return withAppDelegate(config, (config) => {
    const { modResults } = config;
    const imports = CodeGenerator.mergeContents({
      src: modResults.contents,
      newSrc: "internal import ExpoModulesCore",
      tag: "feito-horizontal-bars-import",
      anchor: /^import ReactAppDependencyProvider$/,
      offset: 1,
      comment: "//",
    });
    const delegate = CodeGenerator.mergeContents({
      src: imports.contents,
      newSrc: `  // Keep UIKit's tabs in the same bottom bar on both displays of iPhone Duo.
  @available(iOS 27.1, *)
  private final class HorizontalBarsRoot: ExpoRootViewController {
    override var preferredVerticalBarBehavior: UIVerticalBarBehavior { .disabled }
  }

  override func createRootViewController() -> UIViewController {
    if #available(iOS 27.2, *) {
      centerNavigationTitles()
    }
    if #available(iOS 27.1, *) {
      return HorizontalBarsRoot()
    }
    return super.createRootViewController()
  }

  // A wide window puts the title of the navigation bar at its leading edge. Feito's, as the desktop's
  // compact title, sits centered in the space beside the sidebar.
  @available(iOS 27.2, *)
  private func centerNavigationTitles() {
    let selector = #selector(getter: UINavigationItem.titleAlignment)
    guard let method = class_getInstanceMethod(UINavigationItem.self, selector) else { return }
    let center: @convention(block) (UINavigationItem) -> UINavigationItem.TitleAlignment = { _ in .center }
    method_setImplementation(method, imp_implementationWithBlock(center))
  }`,
      tag: "feito-horizontal-bars",
      anchor: /^class ReactNativeDelegate: ExpoReactNativeFactoryDelegate \{$/,
      offset: 1,
      comment: "//",
    });
    modResults.contents = delegate.contents;
    return config;
  });
};
