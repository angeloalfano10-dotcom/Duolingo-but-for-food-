import React from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useDinnerTheme } from './ThemeProvider';
import { FONT_FAMILY, RADII, SIZES } from './tokens';

export interface FieldProps extends Omit<TextInputProps, 'style'> {
  icon?: React.ReactNode;
  prompt: string;
  value: string;
  onChangeText: (text: string) => void;
  onPaper?: boolean;
  right?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
}

/** The 1.2 rounded field: 17pt corners, 50pt tall, soft translucent surface. */
export function Field({
  icon,
  prompt,
  value,
  onChangeText,
  onPaper = false,
  right,
  containerStyle,
  ...rest
}: FieldProps) {
  const { colors, isDark } = useDinnerTheme();
  const background = onPaper
    ? isDark
      ? 'rgba(255,255,255,0.10)'
      : 'rgba(26,27,30,0.07)'
    : isDark
      ? 'rgba(255,255,255,0.10)'
      : 'rgba(255,255,255,0.55)';

  return (
    <View style={[styles.container, { backgroundColor: background }, containerStyle]}>
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <TextInput
        allowFontScaling
        value={value}
        onChangeText={onChangeText}
        placeholder={prompt}
        placeholderTextColor={colors.textSecondary}
        style={[styles.input, { color: colors.textPrimary }]}
        {...rest}
      />
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 50,
    borderRadius: RADII.field,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
    paddingVertical: 10,
    minHeight: SIZES.minTouchTarget,
  },
  right: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
