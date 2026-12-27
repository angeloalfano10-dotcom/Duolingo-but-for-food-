import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckCircle2, Circle } from 'lucide-react-native';
import { formatAmount, convertIngredientToSystem, useButterthumb, type Version } from '@/core';
import { Body, Caption, Heading, PrimaryButton, BRAND_COLORS } from '@/ui';

export function IngredientReview({ version, close }: { version: Version; close: (added: boolean) => void }) {
  const { shoppingItems, addIngredientsToList, kitchenProfile } = useButterthumb();
  const listed = new Set(shoppingItems.filter(i => !i.checked).map(i => i.name.trim().toLowerCase()));
  const [selected, setSelected] = useState(() => version.ingredients
    .filter(i => !listed.has(i.name.trim().toLowerCase())).map(i => i.id));
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => close(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFF6DA' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 580, alignSelf: 'center', padding: 24, gap: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Heading tone="onButter" style={{ flex: 1 }}>What do you need?</Heading>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => close(false)}>
              <Caption tone="onButter">Cancel</Caption>
            </Pressable>
          </View>
          <Caption tone="onButter">Serves {version.servings} · Uncheck what you have.</Caption>
          <ScrollView>
            {version.ingredients.map(ing => {
              const exists = listed.has(ing.name.trim().toLowerCase());
              const checked = selected.includes(ing.id);
              const Icon = checked || exists ? CheckCircle2 : Circle;
              const item = convertIngredientToSystem(ing, kitchenProfile.defaultUnitSystem);
              return (
                <Pressable key={ing.id} disabled={exists} accessibilityRole="checkbox"
                  accessibilityState={{ checked: exists || checked, disabled: exists }}
                  onPress={() => setSelected(prev => checked ? prev.filter(id => id !== ing.id) : [...prev, ing.id])}
                  style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: exists ? .6 : 1 }}>
                  <Icon size={22} color={BRAND_COLORS.black} />
                  <Body tone="onButter" style={{ flex: 1 }}>{ing.name}</Body>
                  <Caption tone="onButter">{exists ? 'On list' : formatAmount(item.quantity, item.unit)}</Caption>
                </Pressable>
              );
            })}
          </ScrollView>
          <PrimaryButton fullWidth={false} label={selected.length ? `Add ${selected.length} to shopping` : 'Done'} onPress={() => {
            if (selected.length) addIngredientsToList(version.dishId, 1, selected);
            close(selected.length > 0);
          }} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
