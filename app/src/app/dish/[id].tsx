import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { DishScreen } from '@/screens/DishScreen';

export default function DishRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const dishId = Array.isArray(id) ? id[0] : id;

  return <DishScreen dishId={dishId} />;
}
