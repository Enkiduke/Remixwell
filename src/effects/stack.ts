import { getEffect } from './registry';
import type { EffectInstance, ParamDef, ParamValue, ParamValues } from './types';

export function defaultParams(params: ParamDef[]): ParamValues {
  return Object.fromEntries(params.map((param) => [param.key, param.default]));
}

/** Clamps every value to its schema, fills missing ones with defaults and drops keys the schema does not declare. */
export function normalizeParams(params: ParamDef[], value?: Record<string, unknown>): ParamValues {
  const next: ParamValues = {};
  for (const param of params) {
    const raw = value?.[param.key];
    if (param.type === 'number') {
      const number = typeof raw === 'number' && Number.isFinite(raw) ? raw : param.default;
      const stepped = param.step && param.step >= 1 ? Math.round(number) : number;
      next[param.key] = Math.max(param.min, Math.min(param.max, stepped));
    } else if (param.type === 'color') {
      next[param.key] = typeof raw === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw) ? raw : param.default;
    } else if (param.type === 'select') {
      next[param.key] = typeof raw === 'string' && param.options.some((option) => option.value === raw) ? raw : param.default;
    } else {
      next[param.key] = typeof raw === 'boolean' ? raw : param.default;
    }
  }
  return next;
}

let counter = 0;
const nextId = (type: string) => `${type}-${(counter++).toString(36)}`;

/** A new effect instance with default parameters, optionally overridden. Ids only need to be unique within a stack. */
export function makeEffect(type: string, params: Record<string, ParamValue> = {}, id?: string, enabled = true): EffectInstance {
  const def = getEffect(type);
  if (!def) throw new Error(`Unknown effect: ${type}`);
  return { id: id ?? nextId(type), type, enabled, params: normalizeParams(def.params, params) };
}

/** Builds a stack from `[type, params]` pairs with stable ids, for presets. */
export function stackOf(...entries: Array<[string, Record<string, ParamValue>?]>): EffectInstance[] {
  return entries.map(([type, params], index) => makeEffect(type, params ?? {}, `${type}-${index}`));
}

/** Validates an untrusted stack (saved project, imported recipe): unknown effects are dropped, params clamped. */
export function normalizeStack(value: unknown): EffectInstance[] {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  const stack: EffectInstance[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<EffectInstance>;
    const def = typeof raw.type === 'string' ? getEffect(raw.type) : undefined;
    if (!def) continue;
    let id = typeof raw.id === 'string' && raw.id ? raw.id : nextId(def.id);
    while (used.has(id)) id = nextId(def.id);
    used.add(id);
    stack.push({ id, type: def.id, enabled: raw.enabled !== false, params: normalizeParams(def.params, raw.params as Record<string, unknown> | undefined) });
  }
  return stack;
}
