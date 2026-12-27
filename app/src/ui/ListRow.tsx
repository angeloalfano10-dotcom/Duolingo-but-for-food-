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
import * as Haptics from 'expo-haptics';
import { Check, ChevronRight } from 'lucide-react-native';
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
  /** Previous amount shown with strikethrough diff styling (e.g. "was 2") */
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
 * Clean, card-free, divider-free ListRow (BRAND.md v4.2: "No cards, divider lines, badges or boxes around text").
 * - `shopping`: butter tick circle, label, right-aligned tabular amount
 * - `ingredient`: label + tabular amount + optional `was 2` diff highlighted in butter
 * - `navigation`: plain navigation / setting row with 44pt+ touch target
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
          { opacity: pressed ? 0.68 : 1 },
          props.style,
        ]}
      >
        <View
          style={[
            styles.checkbox,
            props.checked
              ? {
                  backgroundColor: colors.checkboxCheckedBg,
                  borderColor: colors.checkboxCheckedBg,
                }
              : {
                  backgroundColor: 'transparent',
                  borderColor: colors.checkboxBorder,
                },
          ]}
        >
          {props.checked ? (
            <Check size={14} strokeWidth={2.5} color={colors.checkboxCheckmark} />
          ) : null}
        </View>

        <View style={styles.labelColumn}>
          <Text
            allowFontScaling
            style={[
              styles.label,
              {
                color: props.checked ? colors.textSecondary : colors.textPrimary,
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
          <Text
            allowFontScaling
            style={[
              styles.amount,
              { color: props.checked ? colors.previousAmount : colors.textSecondary },
            ]}
          >
            {props.amount}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  if (props.variant === 'ingredient') {
    const hasDiff = Boolean(props.previousAmount);

    return (
      <View style={[styles.row, props.style]}>
        <View style={styles.labelColumn}>
          <Text allowFontScaling style={[styles.label, { color: colors.textPrimary }]}>
            {props.label}
          </Text>
          {props.note ?? props.subtitle ? (
            <Text allowFontScaling style={[styles.subtitle, { color: colors.textSecondary }]}>
              {props.note ?? props.subtitle}
            </Text>
          ) : null}
        </View>

        <View style={styles.amountStack}>
          {props.amount ? (
            <Text
              allowFontScaling
              style={[
                styles.amountSemibold,
                { color: hasDiff ? colors.changedAmount : colors.textPrimary },
              ]}
            >
              {props.amount}
            </Text>
          ) : null}
          {hasDiff ? (
            <Text
              allowFontScaling
              style={[styles.diffPrev, { color: colors.previousAmount }]}
            >
              {props.previousAmount?.startsWith('was ')
                ? props.previousAmount
                : `was ${props.previousAmount}`}
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  const content = (
    <>
      {props.leftIcon ? <View style={styles.leftIcon}>{props.leftIcon}</View> : null}
      <View style={styles.labelColumn}>
        <Text allowFontScaling style={[styles.label, { color: colors.textPrimary }]}>
          {props.label}
        </Text>
        {props.subtitle ? (
          <Text allowFontScaling style={[styles.subtitle, { color: colors.textSecondary }]}>
            {props.subtitle}
          </Text>
        ) : null}
      </View>
      {props.value ? (
        <Text
          allowFontScaling
          style={[styles.amount, { color: colors.textSecondary, marginRight: SPACING.xs }]}
        >
          {props.value}
        </Text>
      ) : null}
      {!props.hideChevron ? (
        <ChevronRight size={18} strokeWidth={1.8} color={colors.textSecondary} />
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
          { opacity: pressed ? 0.65 : 1 },
          props.style,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.row, props.style]}>{content}</View>;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: SIZES.minTouchTarget + 8,
    paddingVertical: SPACING.md,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md + 2,
  },
  leftIcon: {
    marginRight: SPACING.md,
  },
  labelColumn: {
    flex: 1,
    paddingRight: SPACING.md,
  },
  label: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.18,
  },
  subtitle: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 20,
    marginTop: 2,
  },
  amountStack: {
    alignItems: 'flex-end',
  },
  amount: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  amountSemibold: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  diffPrev: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 14,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    textDecorationLine: 'line-through',
    marginTop: 1,
  },
});
