import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CookScreen } from '@/screens/CookScreen';
import type { ScreenDataState } from '@/screens/cook-look/types';

function parseState(raw?: string): ScreenDataState {
  if (
    raw === 'loading' ||
    raw === 'empty' ||
    raw === 'error' ||
    raw === 'offline'
  ) {
    return raw;
  }
  return 'ready';
}

export default function CookRoute() {
  const params = useLocalSearchParams<{
    id?: string;
    scale?: string;
    addSeconds?: string;
    timerId?: string;
    state?: string;
  }>();

  const parsedSeconds = params.addSeconds ? Number(params.addSeconds) : undefined;

  return (
    <CookScreen
      key={params.id}
      scale={Number(params.scale) > 0 && Number.isFinite(Number(params.scale)) ? Number(params.scale) : undefined}
      dishId={typeof params.id === 'string' ? params.id : undefined}
      incomingAddSeconds={
        parsedSeconds && Number.isFinite(parsedSeconds) ? parsedSeconds : undefined
      }
      incomingTimerId={typeof params.timerId === 'string' ? params.timerId : undefined}
      state={parseState(typeof params.state === 'string' ? params.state : undefined)}
    />
  );
}
