import { ATMOSPHERE_EFFECTS } from './library/atmosphere';
import { COLOR_EFFECTS } from './library/color';
import { DEPTH_EFFECTS } from './library/depth';
import { DISTORT_EFFECTS } from './library/distort';
import { LIGHT_EFFECTS } from './library/light';
import { STYLIZE_EFFECTS } from './library/stylize';
import type { EffectCategory, EffectDef } from './types';

/** Every effect the pipeline can run, in the order the library lists them within each category. */
export const EFFECTS: EffectDef[] = [
  ...COLOR_EFFECTS, ...LIGHT_EFFECTS, ...STYLIZE_EFFECTS, ...DISTORT_EFFECTS, ...ATMOSPHERE_EFFECTS, ...DEPTH_EFFECTS,
];

export const EFFECT_MAP: ReadonlyMap<string, EffectDef> = new Map(EFFECTS.map((effect) => [effect.id, effect]));

export const EFFECT_CATEGORIES: EffectCategory[] = ['Color', 'Light', 'Stylize', 'Texture', 'Distort', 'Atmosphere', 'Depth'];

export function getEffect(id: string): EffectDef | undefined {
  return EFFECT_MAP.get(id);
}
