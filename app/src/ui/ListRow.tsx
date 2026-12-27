import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useDinnerTheme } from './ThemeProvider';
import { FONT_FAMILY, SIZES, SPACING } from './tokens';

export interface BaseRowProps {
  label: string;
  subtitle?: string;
  style?: StyleProp<ViewStyle>;
}

export interface ShoppingRowProps extends BaseRowProps {
  variant: 'shopping';
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  amount?: string;
}

export interface IngredientRowProps extends BaseRowProps {
  variant: 'ingredient';
  amount?: string;
  /** Previous amount shown with strikethrough diff styling */
  previousAmount?: string;
  note?: string;
}

export interface NavigationRowProps extends BaseRowProps {
  variant: 'navigation';
  value?: string;
  onPress?: () => void;
  leftIcon?: React.ReactNode;
  hideChevron?: boolean;
}

export type ListRowProps = ShoppingRowProps | IngredientRowProps | NavigationRowProps;

/**
 * 1.2 list rows — no cards, no dividers.
 * - shopping: outlined/filled tick circle, plain 21pt label, quiet amount
 * - ingredient: bold amount column (96pt) then plain ingredient name, optional was note
 * - navigation/settings: OptionRow icon + bold 19 title + plain 16 detail
 */
export function ListRow(props: ListRowProps) {
  const { colors } = useDinnerTheme();

  if (props.variant === 'shopping') {
    const handleToggle = () => {
      if (Platform.OS !== 'web') {
        void Haptics.selectionAsync();
      }
      props.onToggle();
    };

    return (
      <Pressable
        onPress={handleToggle}
        disabled={props.disabled}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: props.checked, disabled: props.disabled }}
        accessibilityLabel={`${props.label}${props.amount ? `, ${props.amount}` : ''}`}
        style={({ pressed }) => [
          styles.row,
          styles.shoppingRow,
          { opacity: pressed ? 0.68 : props.checked ? 0.55 : 1 },
          props.style,
        ]}
      >
        <View
          style={[
            styles.checkbox,
            props.checked
              ? { backgroundColor: colors.checkboxCheckedBg, borderColor: colors.checkboxCheckedBg }
              : { backgroundColor: 'transparent', borderColor: colors.checkboxBorder },
          ]}
        >
          {props.checked ? <View style={[styles.checkTick, { borderColor: colors.checkboxCheckmark }]} /> : null}
        </View>

        <View style={styles.labelColumn}>
          <Text
            allowFontScaling
            style={[
              styles.shoppingLabel,
              {
                color: colors.textPrimary,
                textDecorationLine: props.checked ? 'line-through' : 'none',
              },
            ]}
          >
            {props.label}
          </Text>
          {props.subtitle ? (
            <Text allowFontScaling style={[styles.subtitle, { color: colors.textSecondary }]}>
              {props.subtitle}
            </Text>
          ) : null}
        </View>

        {props.amount ? (
          <Text allowFontScaling style={[styles.shoppingAmount, { color: colors.textSecondary }]}>
            {props.amount}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  if (props.variant === 'ingredient') {
    const hasDiff = Boolean(props.previousAmount);
    const amount = props.amount ?? '';

    return (
      <View style={[styles.row, styles.ingredientRow, props.style]}>
        <Text allowFontScaling style={[styles.ingredientAmount, { color: colors.textPrimary }]} numberOfLines={2}>
          {amount}
        </Text>
        <View style={styles.ingredientNameWrap}>
          <Text allowFontScaling style={[styles.ingredientName, { color: colors.textPrimary }]}>
            {props.label}
          </Text>
          {hasDiff ? (
            <Text allowFontScaling style={[styles.diffPrev, { color: colors.textSecondary }]}>
              {props.previousAmount?.startsWith('was ') ? props.previousAmount : `was ${props.previousAmount}`}
            </Text>
          ) : null}
        </View>
        {props.note ?? props.subtitle ? (
          <Text allowFontScaling style={[styles.needNote, { color: colors.changedAmount }]}>
            {props.note ?? props.subtitle}
          </Text>
        ) : null}
      </View>
    );
  }

  const content = (
    <>
      {props.leftIcon ? <View style={styles.leftIcon}>{props.leftIcon}</View> : null}
      <View style={styles.labelColumn}>
        <Text allowFontScaling style={[styles.navLabel, { color: colors.textPrimary }]}>
          {props.label}
        </Text>
        {props.subtitle ? (
          <Text allowFontScaling style={[styles.navSubtitle, { color: colors.textSecondary }]}>
            {props.subtitle}
          </Text>
        ) : null}
      </View>
      {props.value ? (
        <Text allowFontScaling style={[styles.navValue, { color: colors.textSecondary }]}>
          {props.value}
        </Text>
      ) : null}
    </>
  );

  if (props.onPress) {
    return (
      <Pressable
        onPress={props.onPress}
        accessibilityRole="button"
        accessibilityLabel={props.label}
        style={({ pressed }) => [
          styles.row,
          styles.navRow,
          { opacity: pressed ? 0.65 : 1, transform: pressed ? [{ scale: 0.985 }] : [] },
          props.style,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.row, styles.navRow, props.style]}>{content}</View>;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget,
  },
  shoppingRow: {
    minHeight: 48,
    paddingVertical: 4,
    gap: 13,
  },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkTick: {
    width: 10,
    height: 6,
    borderLeftWidth: 2.4,
    borderBottomWidth: 2.4,
    transform: [{ rotate: '-45deg' }, { translateY: -1 }],
  },
  leftIcon: {
    width: 30,
    marginRight: 16,
    alignItems: 'flex-start',
  },
  labelColumn: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  shoppingLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  shoppingAmount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.1,
  },
  subtitle: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 14,
    lineHeight: 19,
    marginTop: 2,
  },
  ingredientRow: {
    minHeight: 40,
    paddingVertical: 7,
    alignItems: 'flex-start',
    gap: 8,
  },
  ingredientAmount: {
    width: 96,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.3,
  },
  ingredientNameWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
  },
  ingredientName: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
  },
  diffPrev: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15.5,
    lineHeight: 20,
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'],
  },
  needNote: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 15.5,
    lineHeight: 20,
  },
  navRow: {
    paddingVertical: 11,
    gap: 4,
  },
  navLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.5,
  },
  navSubtitle: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.15,
    marginTop: 2,
  },
  navValue: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.15,
    marginLeft: SPACING.sm,
  },
});
