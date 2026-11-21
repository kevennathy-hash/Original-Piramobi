import type { Ride } from '../types';

export interface RideAlertLoopInput {
  isDriverOnline: boolean;
  hasActiveRide: boolean;
  openRides: Pick<Ride, 'id'>[];
  mutedRideIds: string[];
  globalMuted: boolean;
}

/**
 * Computes which open rides should keep triggering the continuous driver audio alert.
 * Stops automatically when driver goes offline, accepts/starts a ride, mutes globally,
 * or silences all currently visible pending rides.
 */
export function getActiveAlertRideIds(input: RideAlertLoopInput): string[] {
  if (!input.isDriverOnline || input.hasActiveRide || input.globalMuted) {
    return [];
  }
  const mutedSet = new Set(input.mutedRideIds);
  return input.openRides.map((r) => r.id).filter((id) => !mutedSet.has(id));
}

export function shouldPlayRideAlertLoop(input: RideAlertLoopInput): boolean {
  return getActiveAlertRideIds(input).length > 0;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export async function unlockRideAlertAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

/**
 * Plays a crisp, attention-grabbing two-tone driver dispatch chime via Web Audio API
 * (no external MP3 files required) plus optional device vibration.
 */
export function playDriverRideAlertTone(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([220, 100, 220]);
    } catch {
      // Ignore unsupported vibration calls
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  try {
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.24, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Double chime: A5 -> D6 -> A5
    playTone(880, 0, 0.18);
    playTone(1174.66, 0.2, 0.24);
    playTone(880, 0.48, 0.16);
    return true;
  } catch {
    return false;
  }
}
