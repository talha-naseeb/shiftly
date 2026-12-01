import React, { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { dismissToast, subscribeToToasts, type ToastMessage, type ToastTone } from '../services/toastBus';
import { SHIFTLY_PALETTE, ThemeColors } from '../theme/colors';
import { rtlRow, TYPOGRAPHY } from '../theme/typography';

interface ToastHostProps {
  colors: ThemeColors;
  isRTL: boolean;
}

const TONE_ICONS: Record<ToastTone, ComponentProps<typeof Feather>['name']> = {
  success: 'check-circle',
  error: 'alert-circle',
  warning: 'alert-triangle',
  info: 'info',
};

function toneColors(tone: ToastTone, colors: ThemeColors) {
  switch (tone) {
    case 'success':
      return { background: colors.successBg, foreground: colors.successText };
    case 'error':
      return { background: colors.dangerBg, foreground: colors.dangerText };
    case 'warning':
      return { background: colors.warningBg, foreground: colors.warningText };
    default:
      return { background: colors.accentSoft, foreground: colors.accent };
  }
}

const ToastCard: React.FC<{
  toast: ToastMessage;
  colors: ThemeColors;
  isRTL: boolean;
}> = ({ toast, colors, isRTL }) => {
  const slide = useRef(new Animated.Value(0)).current;
  const palette = toneColors(toast.tone, colors);

  useEffect(() => {
    Animated.timing(slide, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [slide]);

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: palette.background,
          borderColor: palette.foreground,
          opacity: slide,
          transform: [
            {
              translateY: slide.interpolate({
                inputRange: [0, 1],
                outputRange: [-12, 0],
              }),
            },
          ],
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={isRTL ? 'إخفاء التنبيه' : 'Dismiss notification'}
        onPress={() => dismissToast(toast.id)}
      >
        <View style={[styles.row, rtlRow(isRTL)]}>
          <Feather
            name={TONE_ICONS[toast.tone]}
            size={16}
            color={palette.foreground}
          />
          <Text
            style={[styles.text, { color: palette.foreground }]}
            numberOfLines={3}
          >
            {toast.message}
          </Text>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
};

/**
 * Floating status layer shared by the whole app. Driven by the toast bus so
 * services and screens can raise feedback without prop-drilling a handler.
 */
export const ToastHost: React.FC<ToastHostProps> = ({ colors, isRTL }) => {
  const insets = useSafeAreaInsets();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => subscribeToToasts(setToasts), []);

  if (toasts.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      style={[styles.host, { top: insets.top + 8 }]}
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          colors={colors}
          isRTL={isRTL}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 60,
    elevation: 60,
    paddingHorizontal: 16,
    gap: 8,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: SHIFTLY_PALETTE.surfaceCardLight,
    shadowColor: SHIFTLY_PALETTE.surfaceCanvasDark,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  text: {
    ...TYPOGRAPHY.body,
    flex: 1,
    flexShrink: 1,
  },
});
