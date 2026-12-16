import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Image, Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHeaderHeight } from "@react-navigation/elements";
import { useAmbience } from "../data/ambience";
import { WallpaperLayer } from "./wallpaper";
import { fonts, useColors, SIZES } from "./theme";

type Props = {
  /** A line above the content, such as Today's greeting. */
  eyebrow?: string;
  /**
   * Pulling the page down reloads it. The spinner shows only for this pull, until the promise settles: a load
   * the screen starts on its own (as it opens, or when the data changes) never shows it.
   */
  onRefresh?: () => Promise<unknown>;
  /** Lays the content out without the side margins, as the board does. */
  bleed?: boolean;
  withoutAmbience?: boolean;
  /** Leaves a gap between the title (or the eyebrow) and the content, as the task lists have on the web. */
  spaced?: boolean;
  /** The page itself does not scroll, as the board, whose columns scroll each on its own. */
  fixed?: boolean;
  children: ReactNode;
};

/** What a drag inside the page needs of its scroll view: where it is, holding it still and moving it. */
export type PageScroll = {
  offset: () => number;
  /** The visible part of the page, in window coordinates. */
  measure: () => Promise<{ y: number; height: number }>;
  scrollTo: (y: number) => void;
  setScrollEnabled: (enabled: boolean) => void;
};

const PageScrollContext = createContext<PageScroll | null>(null);
export const usePageScroll = () => useContext(PageScrollContext);

/**
 * The scrolling body of a screen. The title is the system navigation bar's large title, which
 * collapses as the content scrolls under it; the scroll view insets itself for the bars.
 */
export function Page(props: Props) {
  return props.fixed ? <FixedPage {...props} /> : <ScrollingPage {...props} />;
}

/**
 * A page that does not scroll, as the board, whose columns scroll each on its own. It is a plain view under the
 * navigation bar rather than a scroll view held still: under a large title, a still scroll view keeps the vertical
 * swipe to fold the title, and the columns' scrolling never starts, leaving their last tasks out of reach.
 */
function FixedPage({ withoutAmbience, children }: Props) {
  const colors = useColors();
  // The bar's height, large title included, as the native header reports it.
  const top = useHeaderHeight();
  const view = useRef<ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const scroll = useMemo<PageScroll>(() => ({
    offset: () => 0,
    measure: () => new Promise((resolve) => {
      if (!view.current) resolve({ y: 0, height: 0 });
      else view.current.measureInWindow((_x, y, _width, height) => resolve({ y, height }));
    }),
    scrollTo: () => undefined,
    setScrollEnabled: () => undefined,
  }), []);
  return (
    <PageScrollContext.Provider value={scroll}>
      <View ref={view} style={[styles.page, { backgroundColor: colors.bg }]}
        onLayout={withoutAmbience ? undefined : ({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
        {!withoutAmbience && size.height > 0 && (
          <View key={size.width} pointerEvents="none" style={[styles.wallpaper, { height: size.height }]}><WallpaperLayer /></View>
        )}
        <View style={{ height: top }} />
        {children}
      </View>
    </PageScrollContext.Provider>
  );
}

function ScrollingPage({ eyebrow, onRefresh, bleed, withoutAmbience, spaced, fixed, children }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { titleFont } = useAmbience();
  // The scroll view is the screen's own content, so the navigation bar finds it: its large title folds
  // into the bar as the page scrolls, and what passes under the bar fades away. The wallpaper rides inside
  // it, kept on the visible part as the page scrolls.
  const offset = useRef(new Animated.Value(0)).current;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const [pulled, setPulled] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const pull = () => {
    if (!onRefresh) return;
    setPulled(true);
    void onRefresh().catch(() => undefined).finally(() => { if (mounted.current) setPulled(false); });
  };
  const scroll = useMemo<PageScroll>(() => ({
    offset: () => scrollY.current,
    measure: () => new Promise((resolve) => {
      if (!scrollView.current) resolve({ y: 0, height: 0 });
      else scrollView.current.measureInWindow((_x, y, _width, height) => resolve({ y, height }));
    }),
    scrollTo: (y) => scrollView.current?.scrollTo({ y, animated: false }),
    setScrollEnabled,
  }), []);
  return (
    <PageScrollContext.Provider value={scroll}>
    <Animated.ScrollView ref={scrollView} scrollEnabled={scrollEnabled && !fixed} style={[styles.page, { backgroundColor: colors.bg }]} keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}
      contentContainerStyle={[!bleed && styles.content, Platform.OS === "ios" ? styles.native : { paddingBottom: insets.bottom + 24 }]}
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
        useNativeDriver: true,
        listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.current = event.nativeEvent.contentOffset.y; },
      })}
      onLayout={withoutAmbience ? undefined : ({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      refreshControl={onRefresh && !fixed ? <RefreshControl refreshing={pulled} onRefresh={pull} tintColor={colors.text2} /> : undefined}>
      {/* Drawn again at each size, as the pattern does not follow its box when the sidebar opens or folds. */}
      {!withoutAmbience && size.height > 0 && (
        <Animated.View key={size.width} pointerEvents="none" style={[styles.wallpaper, { height: size.height, transform: [{ translateY: offset }] }]}>
          <WallpaperLayer />
        </Animated.View>
      )}
      {!!eyebrow && <Text style={[styles.eyebrow, { color: colors.text2,
        fontFamily: titleFont === "cozy" ? fonts.greeting : fonts.text }]}>{eyebrow}</Text>}
      {spaced && <View style={styles.spaced} />}
      {children}
    </Animated.ScrollView>
    </PageScrollContext.Provider>
  );
}

// The illustrations of the web and the desktop (`empty-state.tsx`), the same files.
const ART = {
  completed: require("@feito/ui/assets/empty/completed.webp"),
  connection: require("@feito/ui/assets/empty/connection.webp"),
  focus: require("@feito/ui/assets/empty/focus.webp"),
  inbox: require("@feito/ui/assets/empty/inbox.webp"),
  label: require("@feito/ui/assets/empty/label.webp"),
  project: require("@feito/ui/assets/empty/project.webp"),
  search: require("@feito/ui/assets/empty/search.webp"),
  sync: require("@feito/ui/assets/empty/sync.webp"),
  today: require("@feito/ui/assets/empty/today.webp"),
} as const;

export type EmptyArt = keyof typeof ART;

/**
 * An empty or failed screen, as `.empty-art` on the web: the illustration, then the title and the text. The
 * image is decoration; the title and the text carry the meaning.
 */
/** An illustration with a title and text, centered in the space the page has left below its content. */
export function EmptyState({ image, title, children }: { image?: EmptyArt; title?: string; children?: string }) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  // `max-width: min(200px, 56vw)`, `max-height: clamp(96px, 24dvh, 200px)`.
  const size = Math.min(200, Math.max(96, height * 0.24));
  // Its middle goes to the middle of the screen (of what the keyboard leaves), as the web's centered empty pages; below what the page shows
  // above it, never over it. The room above is measured on screen, so it holds under any header or title.
  const box = useRef<ComponentRef<typeof View>>(null);
  const [lift, setLift] = useState(0);
  const liftRef = useRef(0);
  // A new lift reaches the screen only at the next layout: until then a measure would still see the old place.
  const pending = useRef(false);
  const [placed, setPlaced] = useState(false);
  const [loaded, setLoaded] = useState(!image);
  const shown = useRef(new Animated.Value(0)).current;
  const keyboard = useKeyboardHeight();
  /** Moves the middle to the middle of the screen; says whether it had to move. */
  const center = (done?: (moved: boolean) => void) => box.current?.measureInWindow((_x, y, _width, boxHeight) => {
    const next = Math.max(0, liftRef.current + (height - keyboard) / 2 - (y + boxHeight / 2));
    const moved = Math.abs(next - liftRef.current) > 1;
    if (moved) { liftRef.current = next; pending.current = true; setLift(next); }
    done?.(moved);
  });
  // iOS sets the inset under the header a few frames after the first layout. Measured each frame until it
  // holds still, which happens while a pushed screen is still sliding in, so the screen arrives with the art
  // already in place instead of showing it once the slide is over.
  useEffect(() => {
    let frame = 0;
    let still = 0;
    let handle = 0;
    const next = () => {
      frame += 1;
      if (still >= 3 || frame >= 30) setPlaced(true);
      else handle = requestAnimationFrame(step);
    };
    const step = () => {
      if (pending.current) { next(); return; }
      center((moved) => { still = moved ? 0 : still + 1; next(); });
    };
    handle = requestAnimationFrame(step);
    // A last look once a push has surely ended, in case the bars changed late.
    const late = setTimeout(() => center(), 500);
    return () => { cancelAnimationFrame(handle); clearTimeout(late); };
  }, []);
  useEffect(() => { if (placed) center(); }, [placed, height, keyboard]);
  const visible = placed && loaded;
  useEffect(() => {
    if (visible) Animated.timing(shown, { toValue: 1, duration: 140, useNativeDriver: true }).start();
  }, [visible, shown]);
  return (
    <Animated.View ref={box} onLayout={() => { pending.current = false; if (placed) center(); }} style={[styles.empty, { marginTop: lift, opacity: shown }]}>
      {image && <Image source={ART[image]} style={[styles.art, { width: size, height: size }]} resizeMode="contain"
        onLoadEnd={() => setLoaded(true)} fadeDuration={0} accessibilityIgnoresInvertColors accessible={false} />}
      {!!title && <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>}
      {!!children && <Text style={[styles.emptyText, { color: colors.text2 }]}>{children}</Text>}
    </Animated.View>
  );
}

/** How much of the screen the keyboard covers, 0 while it is down. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardWillShow", (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardWillHide", () => setHeight(0));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  return height;
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  wallpaper: { position: "absolute", top: 0, left: 0, right: 0 },
  content: { paddingHorizontal: SIZES.pagePad },
  native: { paddingBottom: 96 },
  spaced: { height: 14 },
  eyebrow: { fontSize: SIZES.greeting, lineHeight: 22, paddingHorizontal: 4, marginTop: 2 },
  empty: { alignItems: "center", paddingTop: 24, paddingBottom: 32, paddingHorizontal: 16, gap: 4 },
  art: { marginBottom: 12 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 16, textAlign: "center" },
  emptyText: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, textAlign: "center" },
});
