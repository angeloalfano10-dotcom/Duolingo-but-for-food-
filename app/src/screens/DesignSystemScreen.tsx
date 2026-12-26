import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Camera, Mic, Moon, Sun, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Amount,
  Body,
  BrandMark,
  Caption,
  computeScrimOpacity,
  DinnerBackdrop,
  Display,
  FOOD_ACCENT_LIST,
  GlassTabBar,
  type ButterthumbTabKey,
  Heading,
  IconCircleButton,
  ListRow,
  PrimaryButton,
  RADII,
  SPACING,
  TheStill,
  Timer,
  Title,
  useDinnerTheme,
  WCAG_AA_LARGE,
  WCAG_AA_TEXT,
} from '@/ui';

export function DesignSystemScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    colors,
    foodAccent,
    foodPresetId,
    isDark,
    mode,
    reduceMotion,
    reduceTransparency,
    setFoodPreset,
    setMode,
  } = useDinnerTheme();

  const [checkedA, setCheckedA] = useState(false);
  const [checkedB, setCheckedB] = useState(true);
  const [previewTab, setPreviewTab] = useState<ButterthumbTabKey>('tonight');

  const brightBodyScrim = computeScrimOpacity('#F4EFE6', { minContrast: WCAG_AA_TEXT });
  const brightLargeScrim = computeScrimOpacity('#F4EFE6', { minContrast: WCAG_AA_LARGE });
  const dishScrim = computeScrimOpacity(foodAccent.dominantHex, { minContrast: WCAG_AA_TEXT });

  return (
    <DinnerBackdrop>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingTop: insets.top + SPACING.md,
          paddingBottom: insets.bottom + SPACING.huge,
          gap: SPACING.xxxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.headerBlock}>
          <View style={styles.headerTop}>
            <View style={styles.headerBrand}>
              <BrandMark size={40} />
              <View>
                <Heading>Butterthumb UI kit</Heading>
                <Caption tone="secondary">BRAND.md v4.2 · S1 &amp; S2</Caption>
              </View>
            </View>

            <IconCircleButton
              size={46}
              variant="glass"
              accessibilityLabel="Close UI kit"
              onPress={() => router.back()}
              icon={<X size={20} strokeWidth={1.9} color={colors.textPrimary} />}
            />
          </View>

          {/* Plain text Light / Dark switch */}
          <View style={styles.switchRow}>
            {(['dark', 'light'] as const).map((m) => {
              const active = mode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setMode(m)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Switch to ${m} mode`}
                  style={styles.switchOption}
                >
                  {m === 'dark' ? (
                    <Moon
                      size={17}
                      strokeWidth={1.85}
                      color={active ? colors.changedAmount : colors.textSecondary}
                    />
                  ) : (
                    <Sun
                      size={17}
                      strokeWidth={1.85}
                      color={active ? colors.changedAmount : colors.textSecondary}
                    />
                  )}
                  <Body
                    weight={active ? 'semibold' : 'regular'}
                    tone={active ? 'butter' : 'secondary'}
                  >
                    {m === 'dark' ? 'Dark' : 'Light'}
                  </Body>
                </Pressable>
              );
            })}
          </View>

          {/* Food palette switcher */}
          <View style={styles.presetRow}>
            {FOOD_ACCENT_LIST.map((preset) => {
              const active = preset.id === foodPresetId;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => setFoodPreset(preset.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Preview ${preset.name}`}
                  style={styles.presetOption}
                >
                  <Caption
                    weight={active ? 'semibold' : 'regular'}
                    tone={active ? 'butter' : 'secondary'}
                  >
                    {preset.name}
                  </Caption>
                </Pressable>
              );
            })}
          </View>

          <Caption tone="secondary">
            Reduce Transparency: {reduceTransparency ? 'on (solid fallback)' : 'off'} · Reduce Motion: {reduceMotion ? 'on' : 'off'}
          </Caption>
        </View>

        {/* Brand mark */}
        <Section title="App icon" subtitle="A pat of butter (#FFD257) with a thumb pressed into it">
          <View style={styles.brandRow}>
            <BrandMark size={76} />
            <BrandMark size={52} />
            <BrandMark size={36} />
            <BrandMark size={24} />
          </View>
        </Section>

        {/* Colour tokens */}
        <Section title="Colour tokens" subtitle="White, black, butter, dim — everything else comes from dinner">
          <View style={styles.swatchList}>
            <SwatchRow label="white" hex="#FFFFFF" />
            <SwatchRow label="black" hex="#171614" />
            <SwatchRow label="butter" hex="#FFD257" />
            {FOOD_ACCENT_LIST.map((preset) => {
              const mood = isDark ? preset.dark : preset.light;
              return (
                <SwatchRow
                  key={preset.id}
                  label={preset.name}
                  hex={`${mood.backdropTop} → ${mood.backdropBottom}`}
                  swatchHex={mood.backdropTop}
                />
              );
            })}
          </View>
        </Section>

        {/* Typography */}
        <Section title="Type" subtitle="Geist Regular (400) and SemiBold (600) only · Dynamic Type enabled">
          <View style={styles.typeStack}>
            <Display>Dinner gets better every time.</Display>
            <Title>Good time to do the potatoes.</Title>
            <Body>You&apos;ve probably got salt. Rest the chicken under loose foil while the tray finishes.</Body>
            <Caption tone="secondary">Caption · Geist Regular 400 · 15/20</Caption>
            <Timer>26:40</Timer>
            <Amount weight="semibold">1½ tsp of salt · 450 g</Amount>
          </View>
        </Section>

        {/* Buttons */}
        <Section title="Main button and glass controls" subtitle="60pt tall main pill (one per screen) + 62pt glass circles">
          <View style={styles.controlBlock}>
            <View style={styles.actionRow}>
              <PrimaryButton label="Let's cook" onPress={() => undefined} />
              <IconCircleButton
                variant="glass"
                accessibilityLabel="Open camera"
                onPress={() => undefined}
                icon={<Camera size={22} strokeWidth={1.85} color={colors.textPrimary} />}
              />
              <IconCircleButton
                variant="glass"
                accessibilityLabel="Start voice note"
                onPress={() => undefined}
                icon={<Mic size={22} strokeWidth={1.85} color={colors.textPrimary} />}
              />
            </View>
          </View>
        </Section>

        {/* ListRow */}
        <Section title="Rows" subtitle="No cards, divider lines, badges, or boxes around text">
          <View>
            <ListRow
              variant="shopping"
              label="Unsalted butter"
              amount="250 g"
              checked={checkedA}
              onToggle={() => setCheckedA((v) => !v)}
            />
            <ListRow
              variant="shopping"
              label="Flaky sea salt"
              subtitle="You've probably got salt."
              amount="1 tbsp"
              checked={checkedB}
              onToggle={() => setCheckedB((v) => !v)}
            />
            <ListRow
              variant="ingredient"
              label="Garlic cloves"
              amount="4"
              previousAmount="2"
              note="Okay. Next time it's 4 cloves."
            />
            <ListRow
              variant="navigation"
              label="Appearance"
              value={isDark ? 'Dark' : 'Light'}
              onPress={() => setMode(isDark ? 'light' : 'dark')}
            />
          </View>
        </Section>

        {/* GlassTabBar */}
        <Section title="Tab bar" subtitle="Glass pill (Tonight, Cookbook, Shopping) + circular + button">
          <GlassTabBar
            inline
            activeTab={previewTab}
            onSelectTab={setPreviewTab}
            onPressAdd={() => router.push('/add-dish')}
          />
        </Section>

        {/* TheStill (S2) */}
        <Section
          title="TheStill (S2)"
          subtitle="Real photo crop & scrim math. No photo yet uses plain butter (#FFD257)."
        >
          <View style={styles.stillStack}>
            <TheStill
              variant="hero"
              dishName={foodAccent.name}
              dominantHex={foodAccent.dominantHex}
            />

            <Caption tone="secondary" tabular>
              Scrim math check: {foodAccent.name} ({foodAccent.dominantHex}) → opacity {dishScrim.opacity.toFixed(2)} ({dishScrim.effectiveContrast}:1). Bright white plate (#F4EFE6) → body {brightBodyScrim.opacity.toFixed(2)} ({brightBodyScrim.effectiveContrast}:1), large title {brightLargeScrim.opacity.toFixed(2)} ({brightLargeScrim.effectiveContrast}:1).
            </Caption>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <TheStill
                  variant="card"
                  dishName="Prawn spaghetti"
                  testState="loading"
                />
              </View>
              <View style={{ flex: 1 }}>
                <TheStill
                  variant="card"
                  dishName="Chickpea curry"
                  testState="error"
                />
              </View>
            </View>

            <View style={styles.compactRow}>
              <View style={styles.compactItem}>
                <TheStill variant="thumb" dishName="Roast chicken" />
                <Caption tone="secondary">thumb</Caption>
              </View>
              <View style={styles.compactItem}>
                <TheStill variant="circle" dishName="Prawn spaghetti" />
                <Caption tone="secondary">circle</Caption>
              </View>
              <View style={styles.compactItem}>
                <TheStill variant="thumb" dishName="Chickpea curry" testState="error" />
                <Caption tone="secondary">error</Caption>
              </View>
            </View>
          </View>
        </Section>
      </ScrollView>
    </DinnerBackdrop>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Heading>{title}</Heading>
        {subtitle ? <Caption tone="secondary">{subtitle}</Caption> : null}
      </View>
      {children}
    </View>
  );
}

function SwatchRow({
  label,
  hex,
  swatchHex,
}: {
  label: string;
  hex: string;
  swatchHex?: string;
}) {
  return (
    <View style={styles.swatchRow}>
      <View style={[styles.swatchDot, { backgroundColor: swatchHex ?? hex }]} />
      <Body style={{ flex: 1 }}>{label}</Body>
      <Caption tone="secondary" tabular>
        {hex}
      </Caption>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  headerBlock: {
    paddingHorizontal: SPACING.textMargin,
    gap: SPACING.md,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  switchRow: {
    flexDirection: 'row',
    gap: SPACING.xxl,
  },
  switchOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    minHeight: 44,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.lg,
  },
  presetOption: {
    minHeight: 44,
    justifyContent: 'center',
  },
  section: {
    gap: SPACING.md,
    paddingHorizontal: SPACING.textMargin,
  },
  sectionHeader: {
    gap: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.sm,
  },
  swatchList: {
    gap: SPACING.sm,
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 36,
  },
  swatchDot: {
    width: 22,
    height: 22,
    borderRadius: RADII.xs,
  },
  typeStack: {
    gap: SPACING.md,
  },
  controlBlock: {
    marginHorizontal: -4, // 26 - 4 = 22 control margin
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  stillStack: {
    gap: SPACING.md,
  },
  twoCol: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: SPACING.md,
  },
  compactItem: {
    alignItems: 'center',
    gap: SPACING.xs,
  },
});
