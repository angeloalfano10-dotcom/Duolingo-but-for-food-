import React, { useCallback, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ImageSource } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Plus, X } from 'lucide-react-native';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  FONT_FAMILY,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  RADII,
  SIZES,
  SPACING,
  useDinnerTheme,
} from '@/ui';
import { PersonEditorSheet } from './list-table/PersonEditorSheet';
import {
  DEFAULT_IN_IDS,
  formatTableConstraints,
  PREVIEW_PEOPLE,
} from './list-table/previewData';
import { StateView } from './list-table/StateView';
import type { Person, ScreenState } from './list-table/types';

export interface TableScreenProps {
  /** Optional blurred dish photo source behind the table screen */
  photoSource?: ImageSource | string | number | null;
  /** Optional initial household people override */
  initialPeople?: readonly Person[];
  /** Optional initial active person IDs */
  initialInIds?: readonly string[];
  /** Optional initial screen state for preview/testing */
  initialState?: ScreenState;
  /** Primary bottom button label */
  primaryButtonLabel?: string;
  /** Optional callback when closing or saving back to Tonight */
  onClose?: () => void;
  /** Optional callback when retrying from error state */
  onRetry?: () => void;
}

/**
 * S10 — Who's in tonight (BRAND.md v4.2, design/screens/table.png).
 *
 * - Blurred food-photo DinnerBackdrop
 * - One-tap toggle pills to mark each person in or out (44pt+ targets, butter #FFD257 active state)
 * - Add or remove a person cleanly
 * - Allergies are ALWAYS typed by people, NEVER guessed or auto-filled
 * - Clear close/back control and single 60pt white PrimaryButton
 */
export function TableScreen({
  photoSource = null,
  initialPeople = PREVIEW_PEOPLE,
  initialInIds = DEFAULT_IN_IDS,
  initialState = 'ready',
  primaryButtonLabel = 'Back to Tonight',
  onClose,
  onRetry,
}: TableScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();

  const [people, setPeople] = useState<Person[]>(() => [...initialPeople]);
  const [inIds, setInIds] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const id of initialInIds) {
      map[id] = true;
    }
    return map;
  });
  const [screenState, setScreenState] = useState<ScreenState>(initialState);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);

  const effectiveState: ScreenState =
    screenState === 'ready' && people.length === 0 ? 'empty' : screenState;

  const summaryLine = useMemo(
    () => formatTableConstraints(people, inIds),
    [inIds, people]
  );

  const handleClose = useCallback(() => {
    if (onClose) {
      onClose();
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [onClose, router]);

  const handleTogglePerson = useCallback((id: string) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    setInIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }, []);

  const handleOpenAdd = useCallback(() => {
    setEditingPerson(null);
    setEditorVisible(true);
  }, []);

  const handleOpenEdit = useCallback((person: Person) => {
    setEditingPerson(person);
    setEditorVisible(true);
  }, []);

  const handleSavePerson = useCallback(
    (draft: Omit<Person, 'id'> & { id?: string }) => {
      if (draft.id) {
        setPeople((prev) =>
          prev.map((person) =>
            person.id === draft.id ? { ...person, ...draft, id: person.id } : person
          )
        );
        return;
      }

      const newId = `person-${Date.now()}`;
      const newPerson: Person = {
        id: newId,
        name: draft.name,
        allergies: draft.allergies,
        dislikes: draft.dislikes,
        loves: draft.loves,
      };
      setPeople((prev) => [...prev, newPerson]);
      setInIds((prev) => ({ ...prev, [newId]: true }));
      setScreenState((prev) => (prev === 'empty' ? 'ready' : prev));
    },
    []
  );

  const handleRemovePerson = useCallback((personId: string) => {
    setPeople((prev) => prev.filter((person) => person.id !== personId));
    setInIds((prev) => {
      const next = { ...prev };
      delete next[personId];
      return next;
    });
  }, []);

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
      return;
    }
    setScreenState('ready');
  }, [onRetry]);

  return (
    <DinnerBackdrop photoSource={photoSource}>
      <View style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{
            paddingTop: insets.top + SPACING.md,
            paddingBottom: insets.bottom + 116,
            paddingHorizontal: SPACING.textMargin,
            gap: SPACING.xxl,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topRow}>
            <IconCircleButton
              size={44}
              variant="glass"
              accessibilityLabel="Close who's in tonight"
              onPress={handleClose}
              icon={<X size={20} strokeWidth={2} color={colors.textPrimary} />}
            />
          </View>

          <View style={styles.header}>
            <Display>{"Who's in\ntonight?"}</Display>
            {effectiveState === 'offline' ? (
              <Body tone="secondary">
                You&apos;re offline. Changes stay on this phone until you&apos;re back.
              </Body>
            ) : null}
          </View>

          {effectiveState === 'loading' ? (
            <StateView
              mode="loading"
              title="Checking who's around."
              body="Loading your table and any allergies."
            />
          ) : effectiveState === 'error' ? (
            <StateView
              mode="error"
              title="Couldn't load the table."
              body="Give it another try in a second."
              actionLabel="Try again"
              onAction={handleRetry}
            />
          ) : effectiveState === 'empty' ? (
            <StateView
              mode="empty"
              title="Nobody's at the table yet."
              body="Add who you cook for and any allergies we should filter out."
              actionLabel="Add someone"
              onAction={handleOpenAdd}
            />
          ) : (
            <>
              <View style={styles.pillsWrap} accessibilityRole="list">
                {people.map((person) => {
                  const isIn = Boolean(inIds[person.id]);
                  const hasAllergies = person.allergies.length > 0;
                  return (
                    <Pressable
                      key={person.id}
                      onPress={() => handleTogglePerson(person.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isIn }}
                      accessibilityLabel={`${person.name}, ${isIn ? 'in for tonight' : 'out tonight'}${hasAllergies ? `, allergy: ${person.allergies.join(', ')}` : ''}`}
                      style={({ pressed }) => [
                        styles.pill,
                        {
                          backgroundColor: isIn
                            ? BRAND_COLORS.butter
                            : isDark
                              ? 'rgba(255, 255, 255, 0.14)'
                              : 'rgba(23, 22, 20, 0.08)',
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}
                    >
                      <Text
                        allowFontScaling
                        style={[
                          styles.pillLabel,
                          {
                            color: isIn ? BRAND_COLORS.black : colors.textPrimary,
                          },
                        ]}
                      >
                        {person.name}
                      </Text>
                    </Pressable>
                  );
                })}

                <Pressable
                  onPress={handleOpenAdd}
                  accessibilityRole="button"
                  accessibilityLabel="Add someone to the table"
                  style={({ pressed }) => [
                    styles.addPill,
                    {
                      borderColor: colors.checkboxBorder,
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.08)'
                        : 'rgba(23, 22, 20, 0.05)',
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Plus size={20} strokeWidth={2} color={colors.textPrimary} />
                </Pressable>
              </View>

              <Body style={styles.summary}>{summaryLine}</Body>

              <View style={styles.detailsSection}>
                <Caption weight="semibold" tone="secondary">
                  Allergies &amp; tastes — tap to edit
                </Caption>
                <Caption tone="secondary">
                  Allergies are typed by you, never guessed.
                </Caption>

                <View style={styles.peopleList}>
                  {people.map((person) => {
                    const hasAllergies = person.allergies.length > 0;
                    const parts: string[] = [];
                    if (hasAllergies) {
                      parts.push(`Allergy: ${person.allergies.join(', ')}`);
                    }
                    if (person.dislikes.length > 0) {
                      parts.push(`No ${person.dislikes.join(', ').toLowerCase()}`);
                    }
                    if (person.loves.length > 0) {
                      parts.push(`Loves ${person.loves.join(', ').toLowerCase()}`);
                    }
                    const subtitle =
                      parts.length > 0 ? parts.join(' · ') : 'No notes yet';

                    return (
                      <ListRow
                        key={person.id}
                        variant="navigation"
                        label={person.name}
                        subtitle={subtitle}
                        value={hasAllergies ? 'Allergy' : undefined}
                        onPress={() => handleOpenEdit(person)}
                      />
                    );
                  })}
                </View>
              </View>
            </>
          )}
        </ScrollView>

        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
          ]}
        >
          <PrimaryButton
            label={primaryButtonLabel}
            onPress={handleClose}
            variant="photo"
          />
        </View>
      </View>

      <PersonEditorSheet
        visible={editorVisible}
        person={editingPerson}
        onClose={() => setEditorVisible(false)}
        onSave={handleSavePerson}
        onRemove={handleRemovePerson}
      />
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  header: {
    gap: SPACING.sm,
  },
  pillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm + 2,
    alignItems: 'center',
  },
  pill: {
    minHeight: SIZES.minTouchTarget + 2,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: {
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  addPill: {
    width: SIZES.minTouchTarget + 2,
    height: SIZES.minTouchTarget + 2,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: {
    maxWidth: 340,
  },
  detailsSection: {
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  peopleList: {
    marginTop: SPACING.sm,
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    paddingTop: SPACING.md,
  },
});
