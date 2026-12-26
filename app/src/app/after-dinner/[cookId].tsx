import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AfterDinnerScreen } from '@/screens/AfterDinnerScreen';

export default function AfterDinnerRoute() {
  const { cookId } = useLocalSearchParams<{ cookId?: string }>();
  const resolvedCookId = Array.isArray(cookId) ? cookId[0] : cookId;

  return <AfterDinnerScreen cookId={resolvedCookId} />;
}
