import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs, usePathname, useRouter, type Href } from 'expo-router';
import { type ButterthumbTabKey, GlassTabBar } from '@/ui';

const ROUTE_TO_TAB: Record<string, ButterthumbTabKey> = {
  '/': 'tonight',
  '/index': 'tonight',
  '/cookbook': 'cookmarks',
  '/discover': 'dishcovery',
  '/shopping': 'kitchen',
};

const TAB_TO_ROUTE: Record<ButterthumbTabKey, Href> = {
  tonight: '/',
  cookmarks: '/cookbook',
  dishcovery: '/discover',
  kitchen: '/shopping',
};

export default function TabsLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const activeTab: ButterthumbTabKey = ROUTE_TO_TAB[pathname] ?? 'tonight';

  return (
    <View style={styles.root}>
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={() => null}
      >
        <Tabs.Screen name="index" options={{ title: 'Tonight' }} />
        <Tabs.Screen name="cookbook" options={{ title: 'Cookmarks' }} />
        <Tabs.Screen name="discover" options={{ title: 'Dishcovery' }} />
        <Tabs.Screen name="shopping" options={{ title: 'Kitchen' }} />
      </Tabs>
      <GlassTabBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab !== activeTab) router.navigate(TAB_TO_ROUTE[tab]);
        }}
        onPressAdd={() => router.push('/add-dish')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
