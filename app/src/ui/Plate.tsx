import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import { BRAND_COLORS } from './tokens';

export interface PlateProps {
  dishName: string;
  ingredients?: readonly string[];
  photoSource?: ImageSource | string | number | null;
  size: number;
  /** Soft shadow under the plate (on by default, as in 1.2). */
  shadow?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

interface FoodColour {
  match: string;
  hex: string;
}

const FOOD_COLOURS: FoodColour[] = [
  { match: 'tomato', hex: '#C8361F' },
  { match: 'chilli', hex: '#B8261A' },
  { match: 'paprika', hex: '#B4421C' },
  { match: 'beetroot', hex: '#8E1B45' },
  { match: 'strawberr', hex: '#CF2F3F' },
  { match: 'aubergine', hex: '#4A2448' },
  { match: 'red onion', hex: '#8B3A68' },
  { match: 'carrot', hex: '#E8781E' },
  { match: 'squash', hex: '#E9921F' },
  { match: 'pumpkin', hex: '#E08420' },
  { match: 'sweet potato', hex: '#D96E26' },
  { match: 'salmon', hex: '#EC7F5C' },
  { match: 'prawn', hex: '#EE8A6A' },
  { match: 'shrimp', hex: '#EE8A6A' },
  { match: 'saffron', hex: '#EDA019' },
  { match: 'turmeric', hex: '#E0A012' },
  { match: 'curry', hex: '#C98612' },
  { match: 'lemon', hex: '#F2D13C' },
  { match: 'orange', hex: '#EE8A16' },
  { match: 'egg', hex: '#F6B81E' },
  { match: 'corn', hex: '#F2C32E' },
  { match: 'cheese', hex: '#EFC65A' },
  { match: 'parmesan', hex: '#EBD08A' },
  { match: 'basil', hex: '#3F7A2B' },
  { match: 'parsley', hex: '#4C8A2F' },
  { match: 'coriander', hex: '#4E8C34' },
  { match: 'mint', hex: '#3E9457' },
  { match: 'spinach', hex: '#2F6A33' },
  { match: 'kale', hex: '#2C5A34' },
  { match: 'pea', hex: '#6FA83A' },
  { match: 'bean', hex: '#55802F' },
  { match: 'lime', hex: '#8DB02E' },
  { match: 'avocado', hex: '#8FAF45' },
  { match: 'cucumber', hex: '#7EAE5A' },
  { match: 'courgette', hex: '#769B3C' },
  { match: 'leek', hex: '#9DB566' },
  { match: 'lettuce', hex: '#86B14E' },
  { match: 'olive', hex: '#6E6A24' },
  { match: 'chocolate', hex: '#4A2616' },
  { match: 'coffee', hex: '#3E2616' },
  { match: 'soy', hex: '#4A2A14' },
  { match: 'miso', hex: '#A96A28' },
  { match: 'mushroom', hex: '#8E6A4C' },
  { match: 'beef', hex: '#6E2E22' },
  { match: 'lamb', hex: '#7C3A2A' },
  { match: 'pork', hex: '#C08458' },
  { match: 'chicken', hex: '#D39A55' },
  { match: 'bacon', hex: '#A8432E' },
  { match: 'sausage', hex: '#9A4A30' },
  { match: 'honey', hex: '#D99A22' },
  { match: 'walnut', hex: '#8A5A33' },
  { match: 'almond', hex: '#C99A62' },
  { match: 'mussel', hex: '#2D3140' },
  { match: 'tuna', hex: '#A8303A' },
  { match: 'fish', hex: '#D9C3A2' },
  { match: 'cod', hex: '#EBDCC4' },
  { match: 'cream', hex: '#F1E6CC' },
  { match: 'milk', hex: '#F4EEDF' },
  { match: 'yoghurt', hex: '#F3EFE4' },
  { match: 'coconut', hex: '#F0E4CC' },
  { match: 'rice', hex: '#F3EBD6' },
  { match: 'potato', hex: '#E3BD6A' },
  { match: 'onion', hex: '#D9B57E' },
  { match: 'garlic', hex: '#EAD9AE' },
  { match: 'flour', hex: '#D9A861' },
  { match: 'butter', hex: '#F2D57A' },
  { match: 'sugar', hex: '#F1E2C4' },
];

const HERBS = ['basil', 'parsley', 'coriander', 'mint', 'dill', 'spring onion', 'spinach', 'lettuce', 'kale'];

function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRandom(seedText: string) {
  let state = hashString(seedText) || 1469598103;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) / 16777216;
  };
}

function mixHex(a: string, b: string, amount: number): string {
  const parse = (value: string): [number, number, number] => [
    parseInt(value.slice(1, 3), 16),
    parseInt(value.slice(3, 5), 16),
    parseInt(value.slice(5, 7), 16),
  ];
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const r = Math.round(r1 + (r2 - r1) * amount);
  const g = Math.round(g1 + (g2 - g1) * amount);
  const bl = Math.round(b1 + (b2 - b1) * amount);
  return `#${[r, g, bl].map((value) => Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0')).join('')}`;
}

function choosePlateStyle(name: string): 'soup' | 'pasta' | 'rice' | 'salad' | 'bread' | 'sweet' | 'main' {
  const lower = name.toLowerCase();
  const has = (words: string[]) => words.some((word) => lower.includes(word));
  if (has(['soup', 'broth', 'ramen', 'pho', 'laksa', 'chowder', 'bisque', 'stew', 'curry', 'dal', 'tagine', 'gazpacho'])) return 'soup';
  if (has(['spaghetti', 'linguine', 'tagliatelle', 'pappardelle', 'pasta', 'noodle', 'carbonara', 'cacio', 'bucatini'])) return 'pasta';
  if (has(['risotto', 'rice', 'biryani', 'paella', 'pilaf', 'donburi', 'congee'])) return 'rice';
  if (has(['salad', 'slaw', 'crudo', 'ceviche', 'tartare', 'carpaccio'])) return 'salad';
  if (has(['bread', 'loaf', 'focaccia', 'bun', 'brioche', 'naan', 'flatbread', 'roll', 'scone'])) return 'bread';
  if (has(['cake', 'tart', 'pie', 'torte', 'cookie', 'brownie', 'pudding', 'mousse', 'ice cream', 'sorbet', 'parfait', 'pavlova', 'cheesecake', 'gelato'])) return 'sweet';
  return 'main';
}

/**
 * Deterministic painted plate of food, restored from the 1.2 Painter.
 * The same dish always gets the same painting — no stock photos or fake dinner pictures.
 */
export function Plate({
  dishName,
  ingredients = [],
  photoSource,
  size,
  shadow = true,
  style,
  accessibilityLabel,
}: PlateProps) {
  const painted = useMemo(() => buildPainting(dishName, ingredients, size), [dishName, ingredients, size]);
  const hasPhoto = Boolean(photoSource);
  const radius = size / 2;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? `${dishName}${hasPhoto ? '' : ', painted plate'}`}
      style={[
        styles.plate,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        shadow
          ? {
              shadowColor: '#141724',
              shadowOpacity: 0.28,
              shadowRadius: Math.max(6, size * 0.075),
              shadowOffset: { width: size * 0.045, height: size * 0.075 },
              elevation: 8,
            }
          : null,
        style,
      ]}
    >
      {hasPhoto && photoSource ? (
        <Image source={photoSource} contentFit="cover" transition={180} style={StyleSheet.absoluteFill} />
      ) : (
        painted
      )}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.35)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.2)']}
        locations={[0, 0.45, 1]}
        start={{ x: 0.15, y: 0.1 }}
        end={{ x: 0.85, y: 0.95 }}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.rim,
          {
            borderRadius: radius,
            borderWidth: Math.max(1, size * 0.012),
          },
        ]}
      />
    </View>
  );
}

function buildPainting(dishName: string, ingredients: readonly string[], size: number) {
  const all = `${dishName} ${ingredients.join(' ')}`.toLowerCase();
  const random = makeRandom(`${dishName}-${ingredients.join('-')}`);
  const found: string[] = [];
  const herbs: string[] = [];
  for (const ingredient of ingredients.length > 0 ? ingredients : [dishName]) {
    const lower = ingredient.toLowerCase();
    const hit = FOOD_COLOURS.find((entry) => lower.includes(entry.match));
    if (!hit) continue;
    if (HERBS.some((herb) => hit.match.includes(herb))) herbs.push(hit.hex);
    else if (!found.includes(hit.hex)) found.push(hit.hex);
  }
  const base = found[0] ?? '#D39A55';
  const second = found[1] ?? mixHex(base, '#FFFFFF', 0.35);
  const third = found[2] ?? mixHex(second, '#000000', 0.25);
  const herbColour = herbs[0] ?? '#4C8A2F';
  const style = choosePlateStyle(dishName);
  const mid = size / 2;
  const innerRadius = size * 0.385;
  const foodRadius = size * 0.25;

  const near = (radiusFraction: number) => {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * radiusFraction * size;
    return { x: mid + Math.cos(angle) * distance, y: mid + Math.sin(angle) * distance };
  };

  const chunks = Array.from({ length: style === 'salad' ? 18 : 12 }, () => {
    const p = near(0.21);
    return {
      x: p.x,
      y: p.y,
      rx: size * (0.022 + random() * 0.032),
      ry: size * (0.018 + random() * 0.025),
      rotate: random() * 180,
      colour: [base, second, third][Math.floor(random() * 3)] ?? base,
    };
  });

  const leaves = Array.from({ length: style === 'salad' ? 26 : herbs.length > 0 ? 14 : 7 }, () => {
    const p = near(0.20);
    const angle = random() * 360;
    const r = size * (0.022 + random() * 0.03);
    return {
      x: p.x,
      y: p.y,
      r,
      rotate: angle,
      colour: herbs.length > 0 ? herbs[Math.floor(random() * herbs.length)] ?? herbColour : '#4C8A2F',
    };
  });

  const grains = Array.from({ length: 44 }, () => {
    const p = near(0.25);
    return {
      x: p.x,
      y: p.y,
      rx: size * 0.011,
      ry: size * 0.0045,
      rotate: random() * 180,
      colour: random() > 0.75 ? '#E8B93A' : '#2A1B10',
      opacity: 0.45 + random() * 0.3,
    };
  });

  const plateTone = ['#F6F3EC', '#2B2C31', '#D9CDB8', '#25364D'][Math.floor(random() * 4)] ?? '#F6F3EC';
  const plateShade = mixHex(plateTone, '#000000', 0.18);

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <RadialGradient id="plate-rim" cx="35%" cy="25%" r="80%">
          <Stop offset="0" stopColor={mixHex(plateTone, '#FFFFFF', 0.25)} />
          <Stop offset="1" stopColor={plateShade} />
        </RadialGradient>
        <RadialGradient id="plate-well" cx="50%" cy="45%" r="65%">
          <Stop offset="0" stopColor={mixHex(plateTone, '#000000', 0.08)} />
          <Stop offset="1" stopColor={mixHex(plateShade, '#000000', 0.18)} />
        </RadialGradient>
        <RadialGradient id="food-pool" cx="40%" cy="35%" r="75%">
          <Stop offset="0" stopColor={mixHex(base, '#FFFFFF', 0.2)} />
          <Stop offset="1" stopColor={mixHex(base, '#000000', 0.2)} />
        </RadialGradient>
      </Defs>

      <Circle cx={mid} cy={mid + size * 0.015} r={mid * 0.97} fill="rgba(15, 18, 28, 0.25)" />
      <Circle cx={mid} cy={mid} r={mid * 0.975} fill="url(#plate-rim)" />
      <Circle cx={mid} cy={mid} r={innerRadius} fill="url(#plate-well)" stroke="rgba(0,0,0,0.16)" strokeWidth={size * 0.008} />

      {style === 'soup' || style === 'pasta' || style === 'rice' ? (
        <>
          <Circle cx={mid} cy={mid} r={foodRadius} fill="url(#food-pool)" />
          {style === 'pasta'
            ? Array.from({ length: 18 }, (_, index) => {
                const angle = random() * 360;
                return (
                  <Ellipse
                    key={`pasta-${index}`}
                    cx={mid + (random() - 0.5) * size * 0.16}
                    cy={mid + (random() - 0.5) * size * 0.16}
                    rx={size * 0.13}
                    ry={size * 0.055}
                    fill={index % 2 === 0 ? '#EBC160' : mixHex('#EBC160', base, 0.25)}
                    rotation={angle}
                    origin={`${mid}, ${mid}`}
                    opacity={0.92}
                  />
                );
              })
            : null}
          {style === 'rice'
            ? Array.from({ length: 80 }, () => {
                const p = near(0.17);
                return (
                  <Ellipse
                    key={`rice-${p.x}-${p.y}`}
                    cx={p.x}
                    cy={p.y}
                    rx={size * 0.011}
                    ry={size * 0.0045}
                    fill={mixHex('#FBF4DF', base, random() * 0.4)}
                    rotation={random() * 180}
                    opacity={0.9}
                  />
                );
              })
            : null}
          {style === 'soup'
            ? Array.from({ length: 3 }, (_, index) => (
                <Ellipse
                  key={`swirl-${index}`}
                  cx={mid}
                  cy={mid}
                  rx={foodRadius * (0.55 + index * 0.12)}
                  ry={foodRadius * (0.45 + index * 0.1)}
                  fill="none"
                  stroke={mixHex(second, '#FFFFFF', 0.45)}
                  strokeWidth={size * 0.015}
                  opacity={0.55}
                  rotation={index * 35 + 20}
                  origin={`${mid}, ${mid}`}
                />
              ))
            : null}
        </>
      ) : style === 'salad' || style === 'bread' || style === 'sweet' ? (
        <>
          {style === 'sweet' ? (
            <>
              <Ellipse cx={mid * 0.95} cy={mid * 1.02} rx={foodRadius * 1.1} ry={foodRadius * 0.8} fill={mixHex(second, base, 0.3)} />
              <Circle cx={mid * 0.94} cy={mid} r={foodRadius * 0.68} fill={mixHex(base, '#F2D9A0', 0.25)} />
              <Ellipse cx={mid * 1.2} cy={mid * 0.82} rx={foodRadius * 0.38} ry={foodRadius * 0.25} fill="#FBF3DE" rotation={-30} origin={`${mid * 1.2}, ${mid * 0.82}`} />
            </>
          ) : null}
          {style === 'bread' ? (
            <>
              <Ellipse cx={mid * 0.9} cy={mid * 0.95} rx={size * 0.19} ry={size * 0.13} fill="#C98A3E" />
              <Ellipse cx={mid * 1.28} cy={mid * 1.22} rx={size * 0.11} ry={size * 0.08} fill="#D69C4E" />
            </>
          ) : null}
          {style === 'salad'
            ? leaves.map((leaf, index) => (
                <Ellipse
                  key={`salad-${index}`}
                  cx={leaf.x}
                  cy={leaf.y}
                  rx={leaf.r * 1.5}
                  ry={leaf.r * 0.65}
                  fill={leaf.colour}
                  rotation={leaf.rotate}
                  origin={`${leaf.x}, ${leaf.y}`}
                />
              ))
            : null}
        </>
      ) : (
        <>
          <Ellipse cx={mid * 0.92} cy={mid * 1.1} rx={foodRadius * 1.15} ry={foodRadius * 0.6} fill={second} />
          <Path
            d={`M ${mid - foodRadius * 0.75} ${mid + foodRadius * 0.2} C ${mid - foodRadius * 0.4} ${mid - foodRadius * 0.7}, ${mid + foodRadius * 0.4} ${mid - foodRadius * 0.8}, ${mid + foodRadius * 0.95} ${mid + foodRadius * 0.05} C ${mid + foodRadius * 0.55} ${mid + foodRadius * 0.85}, ${mid - foodRadius * 0.25} ${mid + foodRadius * 0.9}, ${mid - foodRadius * 0.75} ${mid + foodRadius * 0.2} Z`}
            fill="url(#food-pool)"
          />
          <Ellipse cx={mid * 1.15} cy={mid * 0.96} rx={foodRadius * 0.38} ry={foodRadius * 0.25} fill={third} opacity={0.55} />
        </>
      )}

      {chunks.map((chunk, index) => (
        <Ellipse
          key={`chunk-${index}`}
          cx={chunk.x}
          cy={chunk.y}
          rx={chunk.rx}
          ry={chunk.ry}
          fill={chunk.colour}
          rotation={chunk.rotate}
          origin={`${chunk.x}, ${chunk.y}`}
          opacity={0.94}
        />
      ))}
      {leaves.map((leaf, index) => (
        <G key={`leaf-${index}`} rotation={leaf.rotate} origin={`${leaf.x}, ${leaf.y}`}>
          <Ellipse cx={leaf.x} cy={leaf.y} rx={leaf.r} ry={leaf.r * 0.45} fill={leaf.colour} />
          <Path
            d={`M ${leaf.x - leaf.r} ${leaf.y} L ${leaf.x + leaf.r} ${leaf.y}`}
            stroke="rgba(255,255,255,0.25)"
            strokeWidth={Math.max(1, size * 0.004)}
          />
        </G>
      ))}
      {grains.map((grain, index) => (
        <Ellipse
          key={`grain-${index}`}
          cx={grain.x}
          cy={grain.y}
          rx={grain.rx}
          ry={grain.ry}
          fill={grain.colour}
          opacity={grain.opacity}
          rotation={grain.rotate}
          origin={`${grain.x}, ${grain.y}`}
        />
      ))}
      <Path
        d={`M ${mid + Math.cos(Math.PI * 1.05) * size * 0.455} ${mid + Math.sin(Math.PI * 1.05) * size * 0.455} A ${size * 0.455} ${size * 0.455} 0 0 1 ${mid + Math.cos(Math.PI * 1.45) * size * 0.455} ${mid + Math.sin(Math.PI * 1.45) * size * 0.455}`}
        fill="none"
        stroke="rgba(255,255,255,0.35)"
        strokeWidth={Math.max(1.5, size * 0.02)}
        strokeLinecap="round"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  plate: {
    overflow: 'visible',
    backgroundColor: BRAND_COLORS.tableLight,
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderColor: 'rgba(255,255,255,0.32)',
  },
});
