import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Line, RadialGradient, Stop, Text } from 'react-native-svg';
import { FONT_FAMILY } from '@/ui';

/** A kitchen timer for dishes without a personal photo. One revolution spans the next whole hour. */
export function DinnerDial({ minutes, size }: { minutes: number; size: number }) {
  const hours = Math.max(1, Math.ceil(minutes / 60));
  const fraction = minutes / (hours * 60);
  return (
    <View accessible accessibilityLabel={`${minutes} minutes total`} style={{ alignSelf: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 240 240">
        <Defs>
          <RadialGradient id="dial" cx="35%" cy="20%" r="80%">
            <Stop offset="0" stopColor="#FFECA2" />
            <Stop offset="1" stopColor="#FFCC42" />
          </RadialGradient>
        </Defs>
        <Circle cx="120" cy="124" r="111" fill="#CF8511" opacity=".25" />
        <Circle cx="120" cy="120" r="111" fill="url(#dial)" stroke="#FFEB98" strokeWidth="2" />
        {Array.from({ length: 60 }, (_, i) => (
          <Line key={i} x1="120" x2="120" y1="18" y2={i % 5 ? 24 : 31}
            rotation={i * 6} origin="120,120" stroke="#281C0F" strokeLinecap="round"
            strokeWidth={i % 5 ? 1.4 : 2.7} opacity={i < fraction * 60 ? 1 : .18} />
        ))}
        <Circle cx="120" cy="120" r="77" fill="#ECA928" />
        <Circle cx="120" cy="118" r="76" fill="url(#dial)" stroke="#FFE78E" strokeWidth="2" />
        <Circle cx="120" cy="54" r="5" fill="#BE421E" rotation={360 * fraction} origin="120,120" />
        <Text x="120" y="135" textAnchor="middle" fill="#201A11" fontFamily={FONT_FAMILY.semibold} fontSize={minutes >= 100 ? 56 : 73}>{minutes}</Text>
        <Text x="120" y="159" textAnchor="middle" fill="#5B421D" fontFamily={FONT_FAMILY.semibold} fontSize="15">minutes</Text>
      </Svg>
    </View>
  );
}
