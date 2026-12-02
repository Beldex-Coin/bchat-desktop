import { useSyncExternalStore } from 'react';

// One playback speed for every voice message, in every chat: picking 1.5x or 2x on one note plays
// the next ones at that speed too, and every note shows it. Kept for the next start of the app.
const STORAGE_KEY = 'bchat-voice-playback-speed';
const SPEEDS = [1, 1.5, 2];

const readSaved = (): number => {
  try {
    const saved = Number(window.localStorage.getItem(STORAGE_KEY));
    return SPEEDS.includes(saved) ? saved : 1;
  } catch (e) {
    return 1;
  }
};

let speed = readSaved();
const listeners = new Set<() => void>();

export const getVoicePlaybackSpeed = () => speed;

export const setVoicePlaybackSpeed = (next: number) => {
  speed = SPEEDS.includes(next) ? next : 1;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(speed));
  } catch (e) {
    // not saved for the next start - it still applies now
  }
  listeners.forEach(listener => listener());
};

/** The next speed of the speed chip: 1x -> 1.5x -> 2x -> 1x. */
export const nextVoicePlaybackSpeed = (current: number) =>
  SPEEDS[(SPEEDS.indexOf(current) + 1) % SPEEDS.length];

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useVoicePlaybackSpeed = () => useSyncExternalStore(subscribe, getVoicePlaybackSpeed);
