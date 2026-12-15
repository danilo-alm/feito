import { useWindowDimensions } from "react-native";

/**
 * The width from which the app shows the sidebar in place of the tab bar: the web's own break
 * between the phone and the desktop layout (`max-width:599px`). It goes by the window, not the
 * device, so it holds on an open iPhone Duo, an iPad and in Split View alike.
 */
export const SIDEBAR_BREAKPOINT = 600;

export function useWide() {
  return useWindowDimensions().width >= SIDEBAR_BREAKPOINT;
}
