import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, History } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Body,
  BRAND_COLORS,
  Caption,
  DinnerBackdrop,
  Display,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  SIZES,
  SPACING,
  TheStill,
  useDinnerTheme,
} from '@/ui';
import {
  buildDishHistoryLine,
  formatIngredientDiff,
  getCurrentAndPreviousVersion,
  getDefaultDishBundle,
  getDishBundle,
} from './tonight-dish/sampleData';
import { StateView } from './tonight-dish/StateView';
import type { Id, ScreenViewState } from './tonight-dish/types';

export interface DishScreenProps {
  dishId?: Id;
  initialViewState?: ScreenViewState;
}

export function DishScreen({
  dishId,
  initialViewState = 'ready',
}: DishScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useDinnerTheme();
  const [viewState, setViewState] = useState<ScreenViewState>(initialViewState);

  const bundle = useMemo(() => {
    if (dishId) return getDishBundle(dishId);
    return getDefaultDishBundle();
  }, [dishId]);

  if (viewState === 'loading') {
    return <StateView state="loading" title="Opening recipe…" />;
  }

  if (viewState === 'empty' || !bundle) {
    return (
      <StateView
        state="empty"
        title="Couldn't find that dish"
        message="It might have been removed from your cookbook."
        actionLabel="Back to Tonight"
        onAction={() => router.replace('/')}
      />
    );
  }

  if (viewState === 'error') {
    return (
      <StateView
        state="error"
        title="Couldn't load the recipe"
        message="Give it another go in a moment."
        actionLabel="Try again"
        onAction={() => setViewState('ready')}
        secondaryLabel="Go back"
        onSecondaryAction={() => router.back()}
      />
    );
  }

  const { current, previous } = getCurrentAndPreviousVersion(bundle);
  const hasPhoto = Boolean(bundle.dish.photoUrl);
  const isOffline = viewState === 'offline';
  const historyLine = buildDishHistoryLine(bundle.dish, current);
  const isButterScreen = !hasPhoto;
  const textTone = isButterScreen ? 'onButter' : 'primary';
  const dimTone = isButterScreen ? 'onButter' : 'secondary';
  const controlIconColor = isButterScreen ? BRAND_COLORS.black : BRAND_COLORS.white;

  const openCook = () => {
    router.push({ pathname: '/cook/[id]', params: { id: bundle.dish.id } } as Href);
  };

  const openHistory = () => {
    router.push({ pathname: '/dish/[id]/history', params: { id: bundle.dish.id } } as Href);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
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
            paddingBottom: Math.max(insets.bottom, 16) + SIZES.mainButtonHeight + SPACING.xxxl,
          }}
          showsVerticalScrollIndicator={false}
        >
          {/* Top hero photo fading smoothly into the DinnerBackdrop (matches dish.png) */}
          {hasPhoto ? (
            <View style={styles.heroWrap}>
              <TheStill
                variant="full"
                source={bundle.dish.photoUrl}
                dishName={bundle.dish.name}
                dominantHex={bundle.visual.dominantHex}
                focalPoint={bundle.visual.photoFocalPoint}
                topScrim
                style={styles.heroStill}
              />
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(23,22,20,0)', 'rgba(23,22,20,0.72)', 'rgba(23,22,20,0.94)']}
                locations={[0.42, 0.82, 1]}
                style={StyleSheet.absoluteFill}
              />
            </View>
          ) : (
            <View style={{ height: insets.top + SPACING.huge + SPACING.lg }} />
          )}

          <View style={styles.content}>
            {isOffline ? (
              <Caption tone={dimTone}>
                You&apos;re offline. Showing your saved version.
              </Caption>
            ) : null}

            <View style={styles.headerBlock}>
              <Display tone={textTone} style={styles.title} accessibilityRole="header">
                {bundle.dish.name}
              </Display>
              <Body tone={dimTone} style={styles.historyLine}>
                {historyLine}
              </Body>
            </View>

            {/* Clean, divider-free ingredient rows with butter diff (`was X`) */}
            <View style={styles.ingredientsList}>
              {current.ingredients.map((ingredient) => {
                const { amount, previousAmount } = formatIngredientDiff(ingredient, previous);
                return (
                  <ListRow
                    key={ingredient.id}
                    variant="ingredient"
                    label={ingredient.name}
                    amount={amount}
                    previousAmount={previousAmount}
                    note={ingredient.estimated ? 'Rough estimate' : undefined}
                    style={styles.ingredientRow}
                  />
                );
              })}
            </View>

            {/* Link to Version History (no cards, no dividers) */}
            <ListRow
              variant="navigation"
              label="Version history"
              value={`Version ${current.number} · ${current.minutes} min`}
              subtitle={
                bundle.versions.length > 1
                  ? `${bundle.versions.length} versions saved`
                  : 'First version saved'
              }
              onPress={openHistory}
              style={styles.historyLinkRow}
            />
          </View>
        </ScrollView>

        {/* Floating top controls */}
        <View style={[styles.topBar, { paddingTop: insets.top + SPACING.sm }]}>
          <IconCircleButton
            size={44}
            variant="glass"
            accessibilityLabel="Go back"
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

          <Pressable
            onPress={openHistory}
            accessibilityRole="button"
            accessibilityLabel="Open version history"
            style={({ pressed }) => [
              styles.historyPill,
              {
                backgroundColor: isButterScreen
                  ? 'rgba(23,22,20,0.08)'
                  : isDark
                    ? 'rgba(23,22,20,0.42)'
                    : 'rgba(255,255,255,0.58)',
                borderColor: isButterScreen ? 'rgba(23,22,20,0.16)' : colors.glassBorder,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <History size={16} strokeWidth={1.9} color={controlIconColor} />
            <Caption
              tone={isButterScreen ? 'onButter' : 'onPhoto'}
              weight="semibold"
              allowFontScaling={false}
            >
              {`v${current.number}`}
            </Caption>
          </Pressable>
        </View>

        {/* Pinned single 60pt main button */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 14) + SPACING.xs },
          ]}
        >
          <PrimaryButton
            label="Cook it again"
            variant={isButterScreen ? 'main' : 'photo'}
            onPress={openCook}
          />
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
  heroWrap: {
    height: 360,
    width: '100%',
    position: 'relative',
  },
  heroStill: {
    height: '100%',
    borderRadius: 0,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyPill: {
    minHeight: SIZES.minTouchTarget,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    paddingHorizontal: SPACING.lg,
  },
  content: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.xl,
  },
  headerBlock: {
    gap: SPACING.sm,
  },
  title: {
    fontSize: 44,
    lineHeight: 47,
    letterSpacing: -1.32,
  },
  historyLine: {
    fontSize: 18,
    lineHeight: 25,
  },
  ingredientsList: {
    gap: 2,
  },
  ingredientRow: {
    paddingVertical: SPACING.sm + 2,
    minHeight: SIZES.minTouchTarget,
  },
  historyLinkRow: {
    marginTop: SPACING.sm,
    minHeight: SIZES.minTouchTarget + 8,
  },
  bottomBar: {
    position: 'absolute',
    left: SPACING.controlMargin,
    right: SPACING.controlMargin,
    bottom: 0,
    flexDirection: 'row',
  },
});
