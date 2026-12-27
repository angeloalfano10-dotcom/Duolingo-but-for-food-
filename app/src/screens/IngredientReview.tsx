import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckCircle2, Circle } from 'lucide-react-native';
import { formatAmount, convertIngredientToSystem, useButterthumb, type Version } from '@/core';
import { Body, Caption, Heading, PrimaryButton, BRAND_COLORS } from '@/ui';

/** The 1.2 review sheet for picking only the ingredients you still need. */
export function IngredientReview({ version, close }: { version: Version; close: (added: boolean) => void }) {
  const { shoppingItems, addIngredientsToList, kitchenProfile } = useButterthumb();
  const listed = new Set(shoppingItems.filter((item) => !item.checked).map((item) => item.name.trim().toLowerCase()));
  const [selected, setSelected] = useState(() => version.ingredients
    .filter((item) => !listed.has(item.name.trim().toLowerCase())).map((item) => item.id));
  const [busy, setBusy] = useState(false);

  const handleAdd = async () => {
    if (selected.length === 0 || busy) {
      close(false);
      return;
    }
    setBusy(true);
    try {
      await addIngredientsToList(version.dishId, 1, selected);
      close(true);
    } catch (error) {
      Alert.alert(
        'Could not add ingredients',
        error instanceof Error && error.message ? error.message : 'Connect to the internet and try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => close(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: BRAND_COLORS.paper }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 580, alignSelf: 'center', padding: 24, gap: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <Heading tone="primary" style={{ flex: 1 }}>What do you need?</Heading>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => close(false)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Body tone="secondary">Cancel</Body>
            </Pressable>
          </View>
          <Caption tone="secondary">Serves {version.servings} · Uncheck what you have.</Caption>
          <ScrollView>
            {version.ingredients.map((ing) => {
              const exists = listed.has(ing.name.trim().toLowerCase());
              const checked = selected.includes(ing.id);
              const Icon = checked || exists ? CheckCircle2 : Circle;
              const item = convertIngredientToSystem(ing, kitchenProfile.defaultUnitSystem);
              return (
                <Pressable key={ing.id} disabled={exists} accessibilityRole="checkbox"
                  accessibilityState={{ checked: exists || checked, disabled: exists }}
                  onPress={() => setSelected((prev) => (checked ? prev.filter((id) => id !== ing.id) : [...prev, ing.id]))}
                  style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: exists ? 0.55 : 1 }}>
                  <Icon size={22} color={BRAND_COLORS.ink} />
                  <Body tone="primary" style={{ flex: 1 }}>{ing.name}</Body>
                  <Caption tone="secondary">{exists ? 'On list' : formatAmount(item.quantity, item.unit)}</Caption>
                </Pressable>
              );
            })}
          </ScrollView>
          <PrimaryButton
            fullWidth={false}
            variant="main"
            loading={busy}
            label={selected.length ? `Add ${selected.length} to shopping` : 'Done'}
            onPress={() => { void handleAdd(); }}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
