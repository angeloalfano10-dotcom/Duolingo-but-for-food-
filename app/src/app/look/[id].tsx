import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LookScreen } from '@/screens/LookScreen';
import type {
  LookFlowStage,
  LookVerdict,
  ScreenDataState,
} from '@/screens/cook-look/types';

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

function parseStage(raw?: string): LookFlowStage {
  if (raw === 'camera' || raw === 'waiting' || raw === 'answer') {
    return raw;
  }
  return 'answer';
}

function parseVerdict(raw?: string): LookVerdict {
  if (
    raw === 'not_yet' ||
    raw === 'ready' ||
    raw === 'fix_it' ||
    raw === 'unclear'
  ) {
    return raw;
  }
  return 'not_yet';
}

export default function LookRoute() {
  const params = useLocalSearchParams<{
    id?: string;
    versionId?: string;
    stepId?: string;
    timerId?: string;
    stage?: string;
    verdict?: string;
    state?: string;
  }>();

  return (
    <LookScreen
      dishId={typeof params.id === 'string' ? params.id : undefined}
      versionId={typeof params.versionId === "string" ? params.versionId : undefined}
      stepId={typeof params.stepId === 'string' ? params.stepId : undefined}
      timerId={typeof params.timerId === 'string' ? params.timerId : undefined}
      initialStage={parseStage(
        typeof params.stage === 'string' ? params.stage : undefined
      )}
      initialVerdict={parseVerdict(
        typeof params.verdict === 'string' ? params.verdict : undefined
      )}
      state={parseState(typeof params.state === 'string' ? params.state : undefined)}
    />
  );
}
