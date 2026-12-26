import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  Caption,
  DinnerBackdrop,
  Display,
  Heading,
  ListRow,
  SPACING,
} from '@/ui';

interface ShellItem {
  id: string;
  label: string;
  amount: string;
  note?: string;
}

const SHELL_ITEMS: readonly ShellItem[] = [
  { id: 'chicken', label: 'Whole chicken', amount: '1½ kg' },
  { id: 'potatoes', label: 'Maris Piper potatoes', amount: '900 g' },
  { id: 'lemon', label: 'Unwaxed lemons', amount: '2' },
  { id: 'salt', label: 'Flaky sea salt', amount: '1 tbsp', note: "You've probably got salt." },
] as const;

export function ShoppingScreen() {
  const insets = useSafeAreaInsets();
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({
    salt: true,
  });

  const toggle = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingTop: insets.top + SPACING.lg,
          paddingBottom: insets.bottom + 116,
          paddingHorizontal: SPACING.textMargin,
          gap: SPACING.xxxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Caption tone="secondary">No cards or divider lines</Caption>
          <Display>Shopping</Display>
          <Body tone="secondary">You&apos;ve probably got salt.</Body>
        </View>

        <View>
          {SHELL_ITEMS.map((item) => (
            <ListRow
              key={item.id}
              variant="shopping"
              label={item.label}
              subtitle={item.note}
              amount={item.amount}
              checked={Boolean(checkedIds[item.id])}
              onToggle={() => toggle(item.id)}
            />
          ))}
        </View>

        <View style={styles.section}>
          <Heading>Changed from last time</Heading>
          <View>
            <ListRow
              variant="ingredient"
              label="Garlic cloves"
              amount="4"
              previousAmount="2"
              note="More garlicky last Sunday"
            />
            <ListRow
              variant="ingredient"
              label="Salted butter"
              amount="60 g"
              previousAmount="40 g"
            />
          </View>
        </View>
      </ScrollView>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  header: {
    gap: SPACING.xs,
  },
  section: {
    gap: SPACING.sm,
  },
});
