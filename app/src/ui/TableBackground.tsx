import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BRAND_COLORS } from './tokens';
import { useDinnerTheme } from './ThemeProvider';

export interface TableBackgroundProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The 1.2 table: pale grey diagonal light with moving window light falling across it.
 * Implemented with native gradients and a slow animated sweep instead of a Metal shader.
 */
export function TableBackground({ children, style }: TableBackgroundProps) {
  const { mode, reduceMotion } = useDinnerTheme();
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      drift.setValue(0.45);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift, reduceMotion]);

  const lightTranslate = drift.interpolate({ inputRange: [0, 1], outputRange: [-28, 34] });
  const lightOpacity = drift.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.55, 0.82, 0.55] });

  return (
    <View style={[styles.root, style]}>
      <LinearGradient
        colors={
          mode === 'dark'
            ? ['#3A3C44', '#2D2F38', '#22242D']
            : [BRAND_COLORS.tableLight, '#BDBCBE', BRAND_COLORS.tableShade]
        }
        locations={[0, 0.52, 1]}
        start={{ x: 0.05, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Window panes and their warm light, caught on the table. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.lightBand,
          {
            opacity: lightOpacity,
            transform: [{ translateX: lightTranslate }, { rotate: '17deg' }],
          },
        ]}
      >
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.34)', 'rgba(255,247,238,0.16)', 'rgba(255,255,255,0)']}
          locations={[0, 0.32, 0.64, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.paneLine} />
        <View style={[styles.paneLine, styles.paneLineTwo]} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.warmGlow,
          {
            opacity: reduceMotion ? 0.34 : lightOpacity,
            transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-16, 18] }) }],
          },
        ]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.12)', 'rgba(255,255,255,0)', 'rgba(30, 32, 44, 0.12)']}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {children}
    </View>
  );
}

/** The dark dusk cooking surface from 1.2 with its warm kitchen glow. */
export function DuskBackground({ children, style }: TableBackgroundProps) {
  return (
    <View style={[styles.root, { backgroundColor: BRAND_COLORS.dusk }, style]}>
      <LinearGradient
        colors={['rgba(92, 82, 69, 0.95)', 'rgba(60, 54, 48, 0.32)', 'rgba(34, 36, 45, 0)']}
        locations={[0, 0.42, 1]}
        start={{ x: 0.05, y: 0.02 }}
        end={{ x: 0.78, y: 0.8 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(12, 13, 18, 0.38)']}
        start={{ x: 0.5, y: 0.4 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  lightBand: {
    position: 'absolute',
    top: '-20%',
    left: '-15%',
    width: '80%',
    height: '145%',
  },
  paneLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '46%',
    width: 10,
    backgroundColor: 'rgba(168, 168, 176, 0.16)',
  },
  paneLineTwo: {
    top: '48%',
    bottom: 'auto',
    left: 0,
    right: 0,
    width: 'auto',
    height: 8,
  },
  warmGlow: {
    position: 'absolute',
    top: '-8%',
    right: '-18%',
    width: '72%',
    height: '60%',
    borderRadius: 999,
    backgroundColor: 'rgba(255, 236, 214, 0.30)',
  },
});
