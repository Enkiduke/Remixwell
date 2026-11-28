import type { ClipTransform } from '../project/types';

export interface Camera { zoom: number; roll: number; panX: number; panY: number }

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Ken Burns motion for a clip: a slow zoom or pan across its whole length. Pan distance is limited to what the
 * zoom leaves spare, so the picture never reveals its edges. Pan values are in the shader's aspect-corrected units.
 */
export function cameraFor(transform: ClipTransform, clipTime: number, clipDuration: number, aspect: number): Camera {
  const amount = Math.max(0, Math.min(1, transform.motionAmount));
  const p = smooth(Math.max(0, Math.min(1, clipDuration > 0 ? clipTime / clipDuration : 0)));
  const reach = 0.06 + amount * 0.24;
  switch (transform.motion) {
    case 'zoomIn': return { zoom: 1 + reach * p, roll: 0, panX: 0, panY: 0 };
    case 'zoomOut': return { zoom: 1 + reach * (1 - p), roll: 0, panX: 0, panY: 0 };
    case 'panLeft':
    case 'panRight':
    case 'panUp':
    case 'panDown': {
      const zoom = 1 + reach;
      const spare = 1 - 1 / zoom;
      const sweep = (p - 0.5) * 2; // -1 .. 1
      if (transform.motion === 'panLeft') return { zoom, roll: 0, panX: sweep * 0.5 * aspect * spare, panY: 0 };
      if (transform.motion === 'panRight') return { zoom, roll: 0, panX: -sweep * 0.5 * aspect * spare, panY: 0 };
      if (transform.motion === 'panUp') return { zoom, roll: 0, panX: 0, panY: -sweep * 0.5 * spare };
      return { zoom, roll: 0, panX: 0, panY: sweep * 0.5 * spare };
    }
    default: return { zoom: 1, roll: 0, panX: 0, panY: 0 };
  }
}
