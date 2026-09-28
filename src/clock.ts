export type Clock = {
  now(): Date;
};

export function systemClock(): Clock {
  return { now: () => new Date() };
}

export function manualClock(start: Date): Clock & { set(instant: Date): void } {
  let current = start;
  return {
    now: () => new Date(current),
    set(instant: Date) {
      current = instant;
    },
  };
}
