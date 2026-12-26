import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Palette, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  BrandMark,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  SPACING,
  useDinnerTheme,
} from '@/ui';

export function AddDishModal() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();

  return (
    <DinnerBackdrop>
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top + SPACING.lg,
            paddingBottom: insets.bottom + SPACING.xxl,
          },
        ]}
      >
        <View style={styles.topRow}>
          <BrandMark size={38} />
          <IconCircleButton
            size={46}
            variant="glass"
            accessibilityLabel="Close"
            onPress={() => router.back()}
            icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
          />
        </View>

        <View style={styles.content}>
          <Caption tone="secondary">Placeholder sheet</Caption>
          <Display>Add a dish</Display>
          <Body tone="secondary">
            Importing recipes and snapping dinner photos connect in a later step. You can inspect all S1 and S2 pieces in the UI kit.
          </Body>

          <ListRow
            variant="navigation"
            label="Open UI kit and design system"
            subtitle="Light and dark modes, food accents, and TheStill"
            leftIcon={<Palette size={20} strokeWidth={1.8} color={colors.textPrimary} />}
            onPress={() => router.replace('/design-system')}
          />
        </View>

        <View style={styles.footer}>
          <PrimaryButton label="Sounds good" onPress={() => router.back()} />
        </View>
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.controlMargin,
  },
  content: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.controlMargin,
  },
});
