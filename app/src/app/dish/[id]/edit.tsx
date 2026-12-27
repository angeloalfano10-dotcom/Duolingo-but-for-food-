import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EditRecipeScreen } from '@/screens/EditRecipeScreen';

export default function EditRecipeRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const dishId = Array.isArray(id) ? id[0] : id;
  return <EditRecipeScreen dishId={dishId} />;
}
