// A sheet that rises from the bottom over a dimmed page (UI_UX_SPEC §5.5). It sits above the phone's navigation bar
// and above the keyboard when a number is being typed; with large text it stops below the top of the screen and its
// content scrolls, so no button is ever cut off (#33); tapping the dimmed page, pressing the phone's Back button or
// dragging the sheet down closes it (owner, 2026-11-30: every overlay closes with a swipe down or a tap on the page)
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Animated, BackHandler, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { makeStyles } from '../theme';
import { FadeIn } from './Motion';

const SHEET_PADDING = 20;
// The most of the screen's height a sheet may take; its content scrolls beyond that
const MAX_SHARE = 0.9;
// A sheet dragged down this far, or flicked down this fast, closes; less, and it springs back
const CLOSE_DRAG_PX = 90;
const CLOSE_FLICK_SPEED = 0.8;

type Props = {
  // What the sheet is, for screen readers ("Close the ayah picker")
  label: string;
  onClose: () => void;
  children: ReactNode;
};

// The dimmed page and the sheet on top of it
export function BottomSheet({ label, onClose, children }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const host = useRef<ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(host);
  const { height } = useWindowDimensions();
  useCloseOnBack(onClose);
  const drag = useDragToClose(onClose);
  return (
    <View ref={host} style={styles.host}>
      <FadeIn durationMs={180} style={styles.scrim}>
        <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('sheet.close', { what: label })} />
      </FadeIn>
      <Animated.View {...drag.handlers} style={{ transform: [{ translateY: drag.offset }] }}>
        <FadeIn rise={40} durationMs={220} style={[styles.sheet, { maxHeight: height * MAX_SHARE - insets.top, paddingBottom: SHEET_PADDING + Math.max(insets.bottom, keyboardOverlap) }]}>
          <View style={styles.handle} />
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} onScroll={drag.onScroll} scrollEventThrottle={16}>
            {children}
          </ScrollView>
        </FadeIn>
      </Animated.View>
    </View>
  );
}

// Dragging the sheet down: it follows the finger and closes past CLOSE_DRAG_PX (or on a flick), else springs back. A
// drag inside the sheet's list counts only while the list is at its top, so scrolling it up and down still works
export function useDragToClose(onClose: () => void) {
  const offset = useRef(new Animated.Value(0)).current;
  const atTop = useRef(true);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  const springBack = () => Animated.spring(offset, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
  const responder = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => atTop.current && gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.5,
    onPanResponderMove: (_event, gesture) => offset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy <= CLOSE_DRAG_PX && gesture.vy <= CLOSE_FLICK_SPEED) {
        springBack();
        return;
      }
      // Back to its place before closing: a panel shown again (the recite screen's results) must not open part-way
      offset.setValue(0);
      latestClose.current();
    },
    onPanResponderTerminate: springBack,
  })).current;
  const onScroll = (event: { nativeEvent: { contentOffset: { y: number } } }) => {
    atTop.current = event.nativeEvent.contentOffset.y <= 0;
  };
  return { offset, handlers: responder.panHandlers, onScroll };
}

// While the sheet is open, the phone's Back button closes it instead of leaving the screen. It listens from the moment
// the sheet opens and never again: the newest listener hears Back first, so a sheet opened over another closes first
// (listening again on every redraw put the sheet underneath first)
function useCloseOnBack(onClose: () => void): void {
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latestClose.current();
      return true;
    });
    return () => subscription.remove();
  }, []);
}

// How far the open keyboard reaches over the bottom of the screen area the sheet sits in (0 when the screen already
// shrank to make room for it, or when it is closed)
function useKeyboardOverlap(host: RefObject<ComponentRef<typeof View> | null>): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      host.current?.measureInWindow((_left, top, _width, height) => setOverlap(Math.max(0, top + height - event.endCoordinates.screenY)));
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [host]);
  return overlap;
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  host: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim },
  fill: { flex: 1 },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: SHEET_PADDING, paddingTop: 10, elevation: 16, shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: -2 } },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 12 },
  scroll: { flexGrow: 0 },
}));
