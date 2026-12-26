import React from 'react';
import {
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
import { BookOpen, Flame, Plus, ShoppingBag } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDinnerTheme } from './ThemeProvider';
import { ELEVATION, FONT_FAMILY, RADII, SIZES, SPACING } from './tokens';

export type ButterthumbTabKey = 'tonight' | 'cookbook' | 'shopping';

export interface GlassTabItem {
  key: ButterthumbTabKey;
  label: string;
}

export const BUTTERTHUMB_TABS: readonly GlassTabItem[] = [
  { key: 'tonight', label: 'Tonight' },
  { key: 'cookbook', label: 'Cookbook' },
  { key: 'shopping', label: 'Shopping' },
] as const;

export interface GlassTabBarProps {
  activeTab: ButterthumbTabKey;
  onSelectTab: (tab: ButterthumbTabKey) => void;
  onPressAdd: () => void;
  /** Inline preview mode skips absolute positioning & safe-area offset */
  inline?: boolean;
  style?: StyleProp<ViewStyle>;
}

function TabIcon({
  tab,
  color,
  size = 19,
}: {
  tab: ButterthumbTabKey;
  color: string;
  size?: number;
}) {
  switch (tab) {
    case 'tonight':
      return <Flame size={size} strokeWidth={1.85} color={color} />;
    case 'cookbook':
      return <BookOpen size={size} strokeWidth={1.85} color={color} />;
    case 'shopping':
      return <ShoppingBag size={size} strokeWidth={1.85} color={color} />;
  }
}

/**
 * Floating bottom glass pill tab bar (62pt tall) with Tonight, Cookbook, Shopping,
 * plus a separate circular `+` button to the right (BRAND.md v4.2).
 * Selected tab uses Butterthumb yellow (#FFD257 in dark mode).
 * Respects iOS Reduce Transparency with a solid fallback surface.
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
  const bottomOffset = inline ? 0 : Math.max(insets.bottom, 12);

  const handleSelect = (tab: ButterthumbTabKey) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    onSelectTab(tab);
  };

  const handleAdd = () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPressAdd();
  };

  const tabItems = BUTTERTHUMB_TABS.map((item) => {
    const isActive = item.key === activeTab;
    const tint = isActive ? colors.selectedTabTint : colors.unselectedTabTint;

    return (
      <Pressable
        key={item.key}
        onPress={() => handleSelect(item.key)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={item.label}
        style={({ pressed }) => [
          styles.tabButton,
          { opacity: pressed ? 0.72 : 1 },
        ]}
      >
        <TabIcon tab={item.key} color={tint} size={19} />
        <Text
          allowFontScaling={false}
          style={[
            styles.tabLabel,
            {
              color: tint,
              fontFamily: isActive ? FONT_FAMILY.semibold : FONT_FAMILY.regular,
            },
          ]}
          numberOfLines={1}
        >
          {item.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View
      pointerEvents="box-none"
      style={[
        inline ? styles.inlineWrapper : styles.floatingWrapper,
        !inline && { bottom: bottomOffset },
        style,
      ]}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.pillOuter,
            ELEVATION.glass,
            { borderColor: colors.glassBorder },
          ]}
        >
          {reduceTransparency ? (
            <View style={[styles.pillInner, { backgroundColor: colors.glassFallback }]}>
              {tabItems}
            </View>
          ) : (
            <BlurView
              intensity={isDark ? 48 : 58}
              tint={isDark ? 'dark' : 'light'}
              style={[styles.pillInner, { backgroundColor: colors.glassFill }]}
            >
              {tabItems}
            </BlurView>
          )}
        </View>

        <Pressable
          onPress={handleAdd}
          accessibilityRole="button"
          accessibilityLabel="Add dish"
          style={({ pressed }) => [
            styles.addOuter,
            ELEVATION.glass,
            {
              borderColor: colors.glassBorder,
              opacity: pressed ? 0.82 : 1,
              transform: !reduceMotion && pressed ? [{ scale: 0.95 }] : [],
            },
          ]}
        >
          {reduceTransparency ? (
            <View style={[styles.addInner, { backgroundColor: colors.glassFallback }]}>
              <Plus size={25} strokeWidth={2} color={colors.textPrimary} />
            </View>
          ) : (
            <BlurView
              intensity={isDark ? 50 : 60}
              tint={isDark ? 'dark' : 'light'}
              style={[styles.addInner, { backgroundColor: colors.glassFill }]}
            >
              <Plus size={25} strokeWidth={2} color={colors.textPrimary} />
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
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    alignItems: 'center',
  },
  inlineWrapper: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    width: '100%',
    maxWidth: 420,
  },
  pillOuter: {
    flex: 1,
    height: SIZES.glassControl,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pillInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  tabButton: {
    flex: 1,
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 13,
    letterSpacing: -0.1,
  },
  addOuter: {
    width: SIZES.glassControl,
    height: SIZES.glassControl,
    borderRadius: SIZES.glassControl / 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  addInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
