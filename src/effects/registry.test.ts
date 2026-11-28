import { describe, expect, it } from 'vitest';
import { EFFECTS } from './registry';
import { paramDeclarations, uniformName } from './define';
import { defaultParams, normalizeStack } from './stack';
const RESERVED = new Set('attribute const uniform varying layout centroid flat smooth noperspective break continue do for while switch case default if else in out inout float double int void bool true false invariant precise discard return mat2 mat3 mat4 vec2 vec3 vec4 ivec2 ivec3 ivec4 bvec2 bvec3 bvec4 uint uvec2 uvec3 uvec4 sampler2D sampler3D samplerCube struct common partition active asm class union enum typedef template this resource goto inline noinline public static extern external interface long short half fixed unsigned superp input output hvec2 hvec3 hvec4 dvec2 dvec3 dvec4 fvec2 fvec3 fvec4 sampler2DRect sampler3DRect sampler2DRectShadow sizeof cast namespace using row_major volatile register packed filter auto'.split(' '));
describe('effect registry and schema', () => {
  it('has unique legal uniforms, valid defaults and ordered pass references', () => {
    expect(new Set(EFFECTS.map((d) => d.id)).size).toBe(EFFECTS.length);
    for (const def of EFFECTS) {
      expect(new Set(def.params.map((p) => p.key)).size).toBe(def.params.length);
      expect(new Set(def.params.map((p) => uniformName(p.key))).size).toBe(def.params.length);
      for (const p of def.params) {
        expect(p.key).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/); expect(uniformName(p.key)).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/);
        expect(RESERVED.has(p.key)).toBe(false); expect(p.key.startsWith('gl_') || p.key.includes('__')).toBe(false);
        expect(paramDeclarations([p])).toContain(uniformName(p.key));
        if (p.type === 'number') { expect(p.default).toBeGreaterThanOrEqual(p.min); expect(p.default).toBeLessThanOrEqual(p.max); }
        if (p.type === 'select') expect(p.options.map((o) => o.value)).toContain(p.default);
      }
      if ('passes' in def) {
        const refs = new Set(['input', 'depth', 'mask']);
        for (const pass of def.passes) { expect(refs.has(pass.id)).toBe(false); for (const ref of Object.values(pass.inputs ?? {})) expect(refs.has(ref)).toBe(true); refs.add(pass.id); }
        expect(defaultParams(def.params).amount).toBe(1);
      }
    }
  });
  it('normalizes unknown effects, duplicate identities and invalid values', () => {
    const stack = normalizeStack([{ id: 'a', type: 'bloom', params: { amount: 8, intensity: NaN } }, { id: 'a', type: 'bloom' }, { type: 'unknown' }]);
    expect(stack).toHaveLength(2); expect(stack[0].params.amount).toBe(1); expect(stack[0].params.intensity).toBe(0.7); expect(stack[0].id).not.toBe(stack[1].id);
  });
});
