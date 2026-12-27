import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDinnerTheme } from './ThemeProvider';
import { ELEVATION, FONT_FAMILY, RADII } from './tokens';

export type ButterthumbTabKey = 'tonight' | 'cookmarks' | 'dishcovery' | 'kitchen';

export interface GlassTabItem {
  key: ButterthumbTabKey;
  label: string;
}

export const BUTTERTHUMB_TABS: readonly GlassTabItem[] = [
  { key: 'tonight', label: 'Tonight' },
  { key: 'cookmarks', label: 'Cookmarks' },
  { key: 'dishcovery', label: 'Dishcovery' },
  { key: 'kitchen', label: 'Kitchen' },
] as const;

export interface GlassTabBarProps {
  activeTab: ButterthumbTabKey;
  onSelectTab: (tab: ButterthumbTabKey) => void;
  onPressAdd: () => void;
  /** Inline preview mode skips absolute positioning & safe-area offset */
  inline?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The 1.2 top navigation: one glass capsule with four words (the current place
 * sits on a soft white capsule) and a separate circular glass plus button.
 */
export function GlassTabBar({
  activeTab,
  onSelectTab,
  onPressAdd,
  inline = false,
  style,
}: GlassTabBarProps) {
  const { colors, isDark, reduceTransparency, reduceMotion } = useDinnerTheme();
  const insets = useSafeAreaInsets();
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    scale.setValue(1);
  }, [activeTab, scale]);

  const handleSelect = (tab: ButterthumbTabKey) => {
    if (tab === activeTab) return;
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onSelectTab(tab);
  };

  const handleAdd = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPressAdd();
  };

  const glassFill = reduceTransparency
    ? isDark
      ? 'rgba(42, 44, 53, 0.94)'
      : 'rgba(244, 243, 241, 0.94)'
    : colors.glassFill;

  const tabItems = BUTTERTHUMB_TABS.map((item) => {
    const isActive = item.key === activeTab;
    return (
      <Pressable
        key={item.key}
        onPress={() => handleSelect(item.key)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={item.label}
        style={({ pressed }) => [
          styles.tabButton,
          isActive && { backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.72)' },
          {
            opacity: pressed ? 0.75 : isActive ? 1 : 0.62,
            transform: !reduceMotion && pressed ? [{ scale: 0.96 }] : [],
          },
        ]}
      >
        <Text
          allowFontScaling
          numberOfLines={1}
          minimumFontScale={0.7}
          style={[styles.tabLabel, { color: colors.textPrimary }]}
        >
          {item.label}
        </Text>
      </Pressable>
    );
  });

  const capsule = <View style={styles.tabsRow}>{tabItems}</View>;

  return (
    <View
      pointerEvents="box-none"
      style={[
        inline ? styles.inlineWrapper : styles.floatingWrapper,
        !inline && { top: insets.top + 2 },
        style,
      ]}
    >
      <View style={styles.row}>
        <View style={[styles.pillOuter, ELEVATION.glass, { borderColor: colors.glassBorder }]}>
          {reduceTransparency ? (
            <View style={[styles.pillInner, { backgroundColor: glassFill }]}>{capsule}</View>
          ) : (
            <BlurView
              intensity={isDark ? 38 : 48}
              tint={isDark ? 'dark' : 'light'}
              style={[styles.pillInner, { backgroundColor: glassFill }]}
            >
              {capsule}
            </BlurView>
          )}
        </View>

        <Pressable
          onPress={handleAdd}
          accessibilityRole="button"
          accessibilityLabel="Add a recipe"
          style={({ pressed }) => [
            styles.addOuter,
            ELEVATION.glass,
            {
              borderColor: colors.glassBorder,
              opacity: pressed ? 0.82 : 1,
              transform: !reduceMotion && pressed ? [{ scale: 0.94 }] : [],
            },
          ]}
        >
          {reduceTransparency ? (
            <View style={[styles.addInner, { backgroundColor: glassFill }]}>
              <Plus size={21} strokeWidth={2} color={colors.textPrimary} />
            </View>
          ) : (
            <BlurView
              intensity={isDark ? 38 : 48}
              tint={isDark ? 'dark' : 'light'}
              style={[styles.addInner, { backgroundColor: glassFill }]}
            >
              <Plus size={21} strokeWidth={2} color={colors.textPrimary} />
            </BlurView>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    left: 10,
    right: 10,
    zIndex: 30,
    alignItems: 'center',
  },
  inlineWrapper: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    maxWidth: 560,
  },
  pillOuter: {
    flex: 1,
    height: 48,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pillInner: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.pill,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15,
    lineHeight: 19,
    letterSpacing: -0.6,
  },
  addOuter: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  addInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
