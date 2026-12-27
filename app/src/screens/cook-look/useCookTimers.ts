import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { CookTimer, Id, LiveActivityTimerPayload } from './types';

export interface UseCookTimersOptions {
  dishId: Id;
  dishName: string;
  initialTimers: CookTimer[];
  /** Restores the timer that was focused before the app was closed. */
  initialActiveTimerId?: Id;
  /**
   * Optional bridge callback for iOS Live Activities (ActivityKit) lock-screen timers.
   * Keep native imports outside this screen module until the Expo config plugin is added.
   */
  onLiveActivitySync?: (payloads: LiveActivityTimerPayload[]) => void;
  /** Called once when a running timer crosses zero. */
  onTimerComplete?: (timer: CookTimer) => void;
}

function hydrateTimers(initialTimers: CookTimer[], now: number): CookTimer[] {
  return initialTimers.map((timer) => {
    if (timer.status === 'running') {
      const endAt = timer.endAt ?? now + Math.max(0, timer.remainingMs);
      const remainingMs = Math.max(0, endAt - now);
      return {
        ...timer,
        endAt: remainingMs > 0 ? endAt : null,
        remainingMs,
        status: remainingMs > 0 ? 'running' : 'done',
      };
    }
    return {
      ...timer,
      endAt: null,
      remainingMs: Math.max(0, timer.remainingMs),
    };
  });
}

function getLiveRemainingMs(timer: CookTimer, now: number): number {
  if (timer.status === 'running' && timer.endAt !== null) {
    return Math.max(0, timer.endAt - now);
  }
  return Math.max(0, timer.remainingMs);
}

/**
 * Wall-clock timestamp (`endAt`) timer engine.
 * - Survives iOS screen lock and app backgrounding by recomputing remaining time
 *   against `Date.now()` whenever `AppState` returns to `active`.
 * - Supports multiple concurrent timers running independently.
 */
export function useCookTimers({
  dishId,
  dishName,
  initialTimers,
  initialActiveTimerId,
  onLiveActivitySync,
  onTimerComplete,
}: UseCookTimersOptions) {
  const [timers, setTimers] = useState<CookTimer[]>(() =>
    hydrateTimers(initialTimers, Date.now())
  );
  const [activeTimerId, setActiveTimerId] = useState<Id>(
    initialActiveTimerId ?? initialTimers[0]?.id ?? 'default-timer'
  );
  const [now, setNow] = useState<number>(() => Date.now());
  const notifiedDoneRef = useRef<Set<Id>>(new Set());

  const syncWithClock = useCallback(() => {
    const currentNow = Date.now();
    setNow(currentNow);
    setTimers((prev) => {
      let changed = false;
      const next = prev.map((timer) => {
        if (timer.status === 'running' && timer.endAt !== null) {
          const remainingMs = Math.max(0, timer.endAt - currentNow);
          if (remainingMs === 0) {
            changed = true;
            if (!notifiedDoneRef.current.has(timer.id)) {
              notifiedDoneRef.current.add(timer.id);
              onTimerComplete?.({ ...timer, remainingMs: 0, endAt: null, status: 'done' });
            }
            return {
              ...timer,
              remainingMs: 0,
              endAt: null,
              status: 'done' as const,
            };
          }
        }
        return timer;
      });
      return changed ? next : prev;
    });
  }, [onTimerComplete]);

  // Tick every 250ms while any timer is running so UI seconds and progress line stay crisp.
  const hasRunning = useMemo(
    () => timers.some((timer) => timer.status === 'running'),
    [timers]
  );

  useEffect(() => {
    if (!hasRunning) return;
    const interval = setInterval(syncWithClock, 250);
    return () => clearInterval(interval);
  }, [hasRunning, syncWithClock]);

  // Re-sync wall clock immediately whenever the app returns from background / lock screen.
  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        syncWithClock();
      }
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, [syncWithClock]);

  // Emit Live Activity payload updates whenever timer state transitions.
  useEffect(() => {
    if (!onLiveActivitySync) return;
    const currentNow = Date.now();
    const payloads: LiveActivityTimerPayload[] = timers.map((timer) => {
      const remainingMs = getLiveRemainingMs(timer, currentNow);
      return {
        timerId: timer.id,
        dishId,
        dishName,
        label: timer.label,
        endAt: timer.endAt,
        remainingSeconds: Math.ceil(remainingMs / 1000),
        status: timer.status,
      };
    });
    onLiveActivitySync(payloads);
  }, [dishId, dishName, onLiveActivitySync, timers]);

  const togglePause = useCallback((timerId: Id) => {
    const currentNow = Date.now();
    setNow(currentNow);
    setTimers((prev) =>
      prev.map((timer) => {
        if (timer.id !== timerId) return timer;
        if (timer.status === 'running') {
          const remainingMs = getLiveRemainingMs(timer, currentNow);
          return {
            ...timer,
            remainingMs,
            endAt: null,
            status: 'paused',
          };
        }
        const seedMs =
          timer.status === 'done'
            ? timer.durationSeconds * 1000
            : Math.max(1000, timer.remainingMs);
        notifiedDoneRef.current.delete(timer.id);
        return {
          ...timer,
          remainingMs: seedMs,
          endAt: currentNow + seedMs,
          status: 'running',
        };
      })
    );
  }, []);

  const addSeconds = useCallback((timerId: Id, deltaSeconds: number) => {
    const currentNow = Date.now();
    setNow(currentNow);
    const deltaMs = deltaSeconds * 1000;
    notifiedDoneRef.current.delete(timerId);
    setTimers((prev) =>
      prev.map((timer) => {
        if (timer.id !== timerId) return timer;
        const baseMs = getLiveRemainingMs(timer, currentNow);
        const nextRemainingMs = Math.max(0, baseMs + deltaMs);
        const nextDurationSeconds = Math.max(
          timer.durationSeconds,
          Math.ceil(nextRemainingMs / 1000)
        );
        if (timer.status === 'running') {
          return {
            ...timer,
            durationSeconds: nextDurationSeconds,
            remainingMs: nextRemainingMs,
            endAt: nextRemainingMs > 0 ? currentNow + nextRemainingMs : null,
            status: nextRemainingMs > 0 ? 'running' : 'done',
          };
        }
        return {
          ...timer,
          durationSeconds: nextDurationSeconds,
          remainingMs: nextRemainingMs,
          endAt: currentNow + nextRemainingMs,
          status: nextRemainingMs > 0 ? 'running' : 'done',
        };
      })
    );
  }, []);

  const addTimer = useCallback((label: string, durationSeconds: number, stepId?: Id) => {
    const currentNow = Date.now();
    const id = `timer-${currentNow}`;
    const newTimer: CookTimer = {
      id,
      label,
      durationSeconds,
      remainingMs: durationSeconds * 1000,
      endAt: currentNow + durationSeconds * 1000,
      status: 'running',
      stepId,
    };
    setNow(currentNow);
    setTimers((prev) => [...prev, newTimer]);
    setActiveTimerId(id);
    return newTimer;
  }, []);

  const activeTimer = useMemo(() => {
    return timers.find((t) => t.id === activeTimerId) ?? timers[0] ?? null;
  }, [activeTimerId, timers]);

  const timersWithLiveRemaining = useMemo(() => {
    return timers.map((timer) => {
      const remainingMs = getLiveRemainingMs(timer, now);
      return {
        ...timer,
        liveRemainingMs: remainingMs,
        liveRemainingSeconds: Math.ceil(remainingMs / 1000),
      };
    });
  }, [now, timers]);

  const activeTimerLive = useMemo(() => {
    if (!activeTimer) return null;
    const remainingMs = getLiveRemainingMs(activeTimer, now);
    return {
      ...activeTimer,
      liveRemainingMs: remainingMs,
      liveRemainingSeconds: Math.ceil(remainingMs / 1000),
    };
  }, [activeTimer, now]);

  return {
    timers: timersWithLiveRemaining,
    activeTimer: activeTimerLive,
    activeTimerId,
    setActiveTimerId,
    togglePause,
    addSeconds,
    addTimer,
    syncWithClock,
  };
}
