import type { BoolParam, ColorParam, EffectDef, NumberParam, ParamDef, SelectParam, WorldDef } from './types';

/** Parameter constructors, so effect files stay one line per control. */
export const num = (key: string, label: string, def: number, min: number, max: number, step = 0.01, extra: Partial<NumberParam> = {}): NumberParam =>
  ({ type: 'number', key, label, default: def, min, max, step, ...extra });
export const color = (key: string, label: string, def: string, help?: string): ColorParam => ({ type: 'color', key, label, default: def, help });
export const select = (key: string, label: string, def: string, options: Array<[string, string]>, help?: string): SelectParam =>
  ({ type: 'select', key, label, default: def, options: options.map(([value, text]) => ({ value, label: text })), help });
export const bool = (key: string, label: string, def: boolean, help?: string): BoolParam => ({ type: 'bool', key, label, default: def, help });

type EffectInput = Omit<EffectDef, 'params'> & { params?: ParamDef[] };

/**
 * Every effect gets an Amount control (how much of the effect is mixed over its input) and, if it listens to audio, a
 * React control. Declaring them here, not per effect, is what keeps the panel and the shaders in agreement.
 */
export function defineEffect(input: EffectInput): EffectDef {
  const params: ParamDef[] = [num('amount', 'Amount', 1, 0, 1, 0.01, { help: 'How much of the effect is mixed in.' })];
  params.push(...(input.params ?? []));
  if (input.reactive) params.push(num('react', 'Audio react', 0.5, 0, 1, 0.01, { help: 'How strongly the music drives this effect.' }));
  return { ...input, params };
}

export function defineWorld(input: WorldDef): WorldDef {
  return input;
}

/** GLSL uniform name for a parameter key: `colorA` -> `uColorA`. */
export const uniformName = (key: string) => `u${key.charAt(0).toUpperCase()}${key.slice(1)}`;

/** `uniform` declarations for a parameter list: numbers/bools/selects are floats, colours are vec3. */
export function paramDeclarations(params: ParamDef[]): string {
  return params.map((param) => `uniform ${param.type === 'color' ? 'vec3' : 'float'} ${uniformName(param.key)};`).join(' ');
}
