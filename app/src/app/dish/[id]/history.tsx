import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Heading,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  SIZES,
  SPACING,
  Title,
} from '@/ui';
import {
  formatIngredientDiff,
  formatShortDate,
  getDefaultDishBundle,
  getDishBundle,
  restoreVersionAsNew,
} from '@/screens/tonight-dish/sampleData';
import { StateView } from '@/screens/tonight-dish/StateView';
import type { Version } from '@/screens/tonight-dish/types';

export default function DishHistoryRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const dishId = Array.isArray(id) ? id[0] : id;

  const [revision, setRevision] = useState(0);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [confirmationText, setConfirmationText] = useState<string | null>(null);

  const bundle = useMemo(() => {
    void revision;
    if (dishId) return getDishBundle(dishId);
    return getDefaultDishBundle();
  }, [dishId, revision]);

  if (!bundle) {
    return (
      <StateView
        state="empty"
        title="No history found"
        message="This dish doesn't have any saved versions yet."
        actionLabel="Go back"
        onAction={() => router.back()}
      />
    );
  }

  const sortedVersions = [...bundle.versions].sort((a, b) => b.number - a.number);
  const currentVersionId = bundle.dish.currentVersionId;
  const activeSelectionId = selectedVersionId ?? currentVersionId;
  const selectedVersion =
    sortedVersions.find((v) => v.id === activeSelectionId) ?? sortedVersions[0];

  const isButterScreen = !bundle.dish.photoUrl;
  const primaryTone = isButterScreen ? 'onButter' : 'primary';
  const secondaryTone = isButterScreen ? 'onButter' : 'secondary';
  const controlIconColor = isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white;
  const canRestore = Boolean(selectedVersion && selectedVersion.id !== currentVersionId);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleRestore = (version: Version) => {
    const created = restoreVersionAsNew(bundle.dish.id, version.id);
    if (!created) return;

    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    setSelectedVersionId(created.id);
    setConfirmationText(
      `Done. Version ${created.number} is ready, using version ${version.number}'s recipe. Older versions are kept.`
    );
    setRevision((prev) => prev + 1);
  };

  return (
    <DinnerBackdrop
      photoSource={bundle.dish.photoUrl}
      preset={bundle.visual.presetId}
      tintHex={bundle.visual.dominantHex}
      noPhoto={isButterScreen}
    >
      <View style={styles.root}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{
            paddingTop: insets.top + SPACING.huge + SPACING.xl,
            paddingBottom: Math.max(insets.bottom, 16) + SIZES.mainButtonHeight + SPACING.xxxl,
            paddingHorizontal: SPACING.textMargin,
            gap: SPACING.xl,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <Caption tone={secondaryTone}>{bundle.dish.name}</Caption>
            <Title tone={primaryTone} accessibilityRole="header">
              Version history
            </Title>
            <Body tone={secondaryTone}>
              Every change makes a new version. Nothing old gets overwritten.
            </Body>
          </View>

          {confirmationText ? (
            <Body
              tone={isButterScreen ? 'onButter' : 'butter'}
              weight="semibold"
              accessibilityLiveRegion="polite"
            >
              {confirmationText}
            </Body>
          ) : null}

          <View style={styles.versionList}>
            {sortedVersions.map((version, index) => {
              const previous = sortedVersions[index + 1];
              const isCurrent = version.id === currentVersionId;
              const isSelected = version.id === selectedVersion?.id;
              const dateLabel = formatShortDate(version.createdAt);

              return (
                <View key={version.id} style={styles.versionBlock}>
                  <Pressable
                    onPress={() => {
                      setSelectedVersionId(version.id);
                      setConfirmationText(null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Version ${version.number}${isCurrent ? ', current version' : ''}, ${version.minutes} minutes`}
                    style={({ pressed }) => [
                      styles.versionRow,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <View style={styles.versionTitleRow}>
                      <Heading
                        tone={
                          isSelected
                            ? isButterScreen
                              ? 'onButter'
                              : 'butter'
                            : primaryTone
                        }
                      >
                        {`Version ${version.number}${isCurrent ? ' · Now' : ''}`}
                      </Heading>
                      <Caption tone={secondaryTone}>
                        {`${version.minutes} min${dateLabel ? ` · ${dateLabel}` : ''}`}
                      </Caption>
                    </View>

                    {version.reason ? (
                      <Body tone={secondaryTone}>{version.reason}</Body>
                    ) : null}
                  </Pressable>

                  {isSelected ? (
                    <View style={styles.expandedIngredients}>
                      {version.ingredients.map((ingredient) => {
                        const { amount, previousAmount } = formatIngredientDiff(
                          ingredient,
                          previous
                        );
                        return (
                          <ListRow
                            key={ingredient.id}
                            variant="ingredient"
                            label={ingredient.name}
                            amount={amount}
                            previousAmount={previousAmount}
                            style={styles.ingredientRow}
                          />
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </ScrollView>

        <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Back to dish"
            onPress={handleBack}
            icon={<ChevronLeft size={22} strokeWidth={2} color={controlIconColor} />}
            style={
              isButterScreen
                ? {
                    backgroundColor: 'rgba(23,22,20,0.08)',
                    borderColor: 'rgba(23,22,20,0.16)',
                  }
                : undefined
            }
          />
        </View>

        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 14) + SPACING.xs },
          ]}
        >
          {canRestore && selectedVersion ? (
            <PrimaryButton
              label={`Bring back version ${selectedVersion.number}`}
              variant={isButterScreen ? 'main' : 'photo'}
              onPress={() => handleRestore(selectedVersion)}
            />
          ) : (
            <PrimaryButton
              label="Back to dish"
              variant={isButterScreen ? 'main' : 'photo'}
              onPress={handleBack}
            />
          )}
        </View>
      </View>
    </DinnerBackdrop>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBlock: {
    gap: SPACING.xs + 2,
  },
  versionList: {
    gap: SPACING.lg,
  },
  versionBlock: {
    gap: SPACING.xs,
  },
  versionRow: {
    minHeight: SIZES.minTouchTarget,
    paddingVertical: SPACING.xs,
    gap: 2,
  },
  versionTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  expandedIngredients: {
    paddingLeft: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  ingredientRow: {
    minHeight: SIZES.minTouchTarget,
    paddingVertical: SPACING.xs + 2,
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    flexDirection: 'row',
  },
});
