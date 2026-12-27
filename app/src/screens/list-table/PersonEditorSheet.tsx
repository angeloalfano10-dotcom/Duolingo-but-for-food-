import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import {
  Body,
  Caption,
  DinnerBackdrop,
  FONT_FAMILY,
  Heading,
  IconCircleButton,
  PrimaryButton,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import { parseCommaList } from './previewData';
import type { Person } from './types';

export interface PersonEditorSheetProps {
  visible: boolean;
  /** Pass null when adding a brand new person */
  person: Person | null;
  onClose: () => void;
  onSave: (draft: Omit<Person, 'id'> & { id?: string }) => void | Promise<void>;
  onRemove?: (personId: string) => void | Promise<void>;
}

/**
 * Clean native modal sheet for adding/editing a household member.
 *
 * CRITICAL (TASKS.md S10):
 * Allergies are ONLY ever typed by people, NEVER guessed or auto-filled.
 * Fields start empty for new people and explicitly explain how allergies filter Tonight.
 */
export function PersonEditorSheet({
  visible,
  person,
  onClose,
  onSave,
  onRemove,
}: PersonEditorSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useDinnerTheme();

  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [allergiesText, setAllergiesText] = useState('');
  const [dislikesText, setDislikesText] = useState('');
  const [lovesText, setLovesText] = useState('');

  useEffect(() => {
    if (!visible) return;
    if (person) {
      setName(person.name);
      setAllergiesText(person.allergies.join(', '));
      setDislikesText(person.dislikes.join(', '));
      setLovesText(person.loves.join(', '));
    } else {
      // Never guess or auto-fill allergies or preferences
      setName('');
      setAllergiesText('');
      setDislikesText('');
      setLovesText('');
    }
  }, [person, visible]);

  const trimmedName = name.trim();
  const canSave = trimmedName.length > 0 && !busy;

  const handleSave = async () => {
    if (!canSave) return;
    setBusy(true);
    try { await onSave({
      id: person?.id,
      name: trimmedName,
      allergies: parseCommaList(allergiesText),
      dislikes: parseCommaList(dislikesText),
      loves: parseCommaList(lovesText),
    });
    onClose(); } catch { Alert.alert('Could not save this person', 'Your changes remain here. Connect and retry.'); } finally { setBusy(false); }
  };

  const handleRemove = async () => {
    if (!person || !onRemove || busy) return;
    setBusy(true);
    try { await onRemove(person.id); onClose(); } catch { Alert.alert('Could not remove this person', 'Connect and retry.'); } finally { setBusy(false); }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <DinnerBackdrop>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{
              paddingTop: Math.max(insets.top, SPACING.lg),
              paddingBottom: Math.max(insets.bottom, SPACING.xl) + SPACING.xxl,
              paddingHorizontal: SPACING.textMargin,
              gap: SPACING.xxl,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.topBar}>
              <Heading>{person ? `Edit ${person.name}` : 'Add someone'}</Heading>
              <IconCircleButton
                size={44}
                variant="glass"
                accessibilityLabel="Close"
                onPress={onClose}
                icon={<X size={20} strokeWidth={2} color={colors.textPrimary} />}
              />
            </View>

            <View style={styles.field}>
              <Caption weight="semibold" tone="secondary">
                Name
              </Caption>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Their name"
                placeholderTextColor={colors.textSecondary}
                autoFocus={!person}
                returnKeyType="next"
                allowFontScaling
                accessibilityLabel="Person's name"
                style={[styles.input, { color: colors.textPrimary }]}
              />
            </View>

            <View style={styles.field}>
              <Caption weight="semibold" style={{ color: colors.changedAmount }}>
                Allergies — filtered out first
              </Caption>
              <Body tone="secondary" style={styles.helper}>
                Type allergies yourself, separated by commas. We never guess these.
              </Body>
              <TextInput
                value={allergiesText}
                onChangeText={setAllergiesText}
                placeholder="None typed yet"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                allowFontScaling
                accessibilityLabel="Allergies, separated by commas. Typed by you, never guessed."
                style={[styles.input, { color: colors.textPrimary }]}
              />
            </View>

            <View style={styles.field}>
              <Caption weight="semibold" tone="secondary">
                Dislikes
              </Caption>
              <TextInput
                value={dislikesText}
                onChangeText={setDislikesText}
                placeholder="e.g. coriander, olives"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                allowFontScaling
                accessibilityLabel="Dislikes, separated by commas"
                style={[styles.input, { color: colors.textPrimary }]}
              />
            </View>

            <View style={styles.field}>
              <Caption weight="semibold" tone="secondary">
                Loves
              </Caption>
              <TextInput
                value={lovesText}
                onChangeText={setLovesText}
                placeholder="e.g. garlic, roast potatoes"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                allowFontScaling
                accessibilityLabel="Loves, separated by commas"
                style={[styles.input, { color: colors.textPrimary }]}
              />
            </View>

            <View style={styles.actions}>
              <PrimaryButton
                label={person ? 'Save changes' : 'Add to table'}
                onPress={handleSave}
                disabled={!canSave}
                variant="main"
              />

              {person && onRemove && person.id !== 'you' ? (
                <Pressable
                  onPress={handleRemove}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${person.name} from the table`}
                  style={({ pressed }) => [
                    styles.removeButton,
                    { opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  <Caption tone="secondary">Remove {person.name}</Caption>
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </DinnerBackdrop>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  field: {
    gap: SPACING.xs,
  },
  helper: {
    fontSize: 15,
    lineHeight: 20,
  },
  input: {
    minHeight: SIZES.minTouchTarget + 6,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 18,
    lineHeight: 24,
    paddingHorizontal: 15,
    paddingVertical: SPACING.sm,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderRadius: 17,
  },
  actions: {
    paddingTop: SPACING.md,
    gap: SPACING.sm,
  },
  removeButton: {
    minHeight: SIZES.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
