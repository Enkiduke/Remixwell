import type { TransitionType } from './types';

export const TRANSITIONS: Array<{ type: TransitionType; label: string; group: 'Fades' | 'Wipes & slides' | 'Stylish' }> = [
  { type: 'crossfade', label: 'Cross fade', group: 'Fades' },
  { type: 'dipBlack', label: 'Fade through black', group: 'Fades' },
  { type: 'dipWhite', label: 'Fade through white', group: 'Fades' },
  { type: 'blurDissolve', label: 'Blur dissolve', group: 'Fades' },
  { type: 'wipeLeft', label: 'Wipe left', group: 'Wipes & slides' },
  { type: 'wipeRight', label: 'Wipe right', group: 'Wipes & slides' },
  { type: 'wipeUp', label: 'Wipe up', group: 'Wipes & slides' },
  { type: 'wipeDown', label: 'Wipe down', group: 'Wipes & slides' },
  { type: 'slideLeft', label: 'Slide left', group: 'Wipes & slides' },
  { type: 'slideRight', label: 'Slide right', group: 'Wipes & slides' },
  { type: 'circle', label: 'Circle reveal', group: 'Stylish' },
  { type: 'zoom', label: 'Zoom', group: 'Stylish' },
  { type: 'lightLeak', label: 'Light leak', group: 'Stylish' },
  { type: 'glitch', label: 'Glitch', group: 'Stylish' },
];

export const transitionLabel = (type: TransitionType) => TRANSITIONS.find((t) => t.type === type)?.label ?? type;

/** Drag-and-drop payload types shared by the libraries and the timeline. */
export const DND = {
  asset: 'application/x-remixwell-asset',
  effect: 'application/x-remixwell-effect',
  transition: 'application/x-remixwell-transition',
} as const;
