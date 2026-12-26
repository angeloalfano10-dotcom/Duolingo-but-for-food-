import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { type ButterthumbTabKey, GlassTabBar } from '@/ui';

const ROUTE_TO_TAB: Record<string, ButterthumbTabKey> = {
  index: 'tonight',
  cookbook: 'cookbook',
  shopping: 'shopping',
};

const TAB_TO_ROUTE: Record<ButterthumbTabKey, '/' | '/cookbook' | '/shopping'> = {
  tonight: '/',
  cookbook: '/cookbook',
  shopping: '/shopping',
};

export default function TabsLayout() {
  const router = useRouter();

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state }) => {
        const currentRoute = state.routes[state.index]?.name ?? 'index';
        const activeTab: ButterthumbTabKey = ROUTE_TO_TAB[currentRoute] ?? 'tonight';

        return (
          <GlassTabBar
            activeTab={activeTab}
            onSelectTab={(tab) => router.navigate(TAB_TO_ROUTE[tab])}
            onPressAdd={() => router.push('/add-dish')}
          />
        );
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Tonight' }} />
      <Tabs.Screen name="cookbook" options={{ title: 'Cookbook' }} />
      <Tabs.Screen name="shopping" options={{ title: 'Shopping' }} />
    </Tabs>
  );
}
