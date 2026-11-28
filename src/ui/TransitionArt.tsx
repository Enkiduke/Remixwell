import type { CSSProperties } from 'react';
import type { TransitionType } from '../project/types';

const A: CSSProperties = { position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #f47c5b, #8a3b6e)' };
const B: CSSProperties = { position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #3a7bd5, #2a2f6e)' };

/** A looping mini-animation of each transition, built from two coloured panels. */
const ANIM: Record<TransitionType, string> = {
  crossfade: 'rw-fade', dipBlack: 'rw-fade', dipWhite: 'rw-fade', blurDissolve: 'rw-blur', zoom: 'rw-zoom',
  wipeLeft: 'rw-wipe-left', wipeRight: 'rw-wipe-right', wipeUp: 'rw-wipe-up', wipeDown: 'rw-wipe-down',
  slideLeft: 'rw-slide-left', slideRight: 'rw-slide-right', circle: 'rw-circle', lightLeak: 'rw-fade', glitch: 'rw-glitch',
};

export function TransitionArt({ type }: { type: TransitionType }) {
  const dip = type === 'dipBlack' ? '#000' : type === 'dipWhite' ? '#fff' : type === 'lightLeak' ? 'radial-gradient(circle at 30% 70%, #ffd29a, #ff8a3d55 45%, transparent 70%)' : null;
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <div style={A} />
      {dip && <div style={{ position: 'absolute', inset: 0, background: dip, animation: 'rw-dip 2.4s ease-in-out infinite' }} />}
      <div style={{ ...B, animation: `${ANIM[type]} 2.4s ease-in-out infinite` }} />
    </div>
  );
}
