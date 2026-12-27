import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Plus } from 'lucide-react-native';
import {
  FONT_FAMILY,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';

export interface QuickAddRowProps {
  onAdd: (name: string, amount: string) => boolean | void | Promise<boolean | void>;
  placeholder?: string;
}

/**
 * Clean, card-free, divider-free quick add item row for S9 Shopping list.
 * Sits directly on the food-blurred backdrop with 44pt+ touch targets.
 */
export function QuickAddRow({
  onAdd,
  placeholder = 'Add something else',
}: QuickAddRowProps) {
  const { colors } = useDinnerTheme();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !busy;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setBusy(true);
    try {
      const result = await onAdd(trimmedName, amount.trim());
      if (result !== false) { setName(''); setAmount(''); }
    } finally { setBusy(false); }
  };

  return (
    <View style={styles.row}>
      <Pressable
        onPress={handleSubmit}
        disabled={!canSubmit}
        accessibilityRole="button"
        accessibilityLabel={canSubmit ? `Add ${trimmedName}` : 'Add item'}
        accessibilityState={{ disabled: !canSubmit }}
        style={({ pressed }) => [
          styles.addCircle,
          {
            borderColor: canSubmit ? colors.checkboxCheckedBg : colors.checkboxBorder,
            backgroundColor: canSubmit ? colors.checkboxCheckedBg : 'transparent',
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Plus
          size={15}
          strokeWidth={2.2}
          color={canSubmit ? colors.checkboxCheckmark : colors.textSecondary}
        />
      </Pressable>

      <TextInput
        value={name}
        editable={!busy}
        submitBehavior="submit"
        onChangeText={setName}
        onSubmitEditing={handleSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        returnKeyType="done"
        allowFontScaling
        accessibilityLabel="New shopping item name"
        style={[
          styles.nameInput,
          {
            color: colors.textPrimary,
          },
        ]}
      />

      {trimmedName.length > 0 ? (
        <TextInput
          value={amount}
          editable={!busy}
          submitBehavior="submit"
          onChangeText={setAmount}
          onSubmitEditing={handleSubmit}
          placeholder="Amount"
          placeholderTextColor={colors.textSecondary}
          returnKeyType="done"
          allowFontScaling
          accessibilityLabel="New shopping item amount"
          style={[
            styles.amountInput,
            {
              color: colors.textSecondary,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 15,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  addCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md + 2,
  },
  nameInput: {
    flex: 1,
    minHeight: SIZES.minTouchTarget,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.18,
    paddingVertical: SPACING.sm,
  },
  amountInput: {
    width: 88,
    minHeight: SIZES.minTouchTarget,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
    paddingVertical: SPACING.sm,
    marginLeft: SPACING.sm,
  },
});
