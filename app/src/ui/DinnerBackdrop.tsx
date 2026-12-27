import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import { DuskBackground, TableBackground } from './TableBackground';

export interface DinnerBackdropProps {
  children?: React.ReactNode;
  /** Kept for compatibility; the 1.2 table is the default surface. */
  photoSource?: ImageSource | string | number | null;
  preset?: string;
  mode?: 'dark' | 'light';
  tintHex?: string;
  /** Legacy prop; the no-photo butter screen was replaced by the 1.2 table and plates. */
  noPhoto?: boolean;
  /** Surface tone: light table (default) or the dusk cooking/after-dinner surface. */
  tone?: 'table' | 'dusk';
  style?: StyleProp<ViewStyle>;
}

/**
 * Full-bleed background restored from 1.2: the pale table with moving window light,
 * or the dark dusk kitchen surface for cooking and after-dinner notes.
 */
export function DinnerBackdrop({
  children,
  tone = 'table',
  style,
}: DinnerBackdropProps) {
  if (tone === 'dusk') {
    return (
      <DuskBackground style={[styles.container, style]}>
        {children}
      </DuskBackground>
    );
  }
  return (
    <TableBackground style={[styles.container, style]}>
      {children}
    </TableBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
