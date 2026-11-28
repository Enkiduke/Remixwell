import { color, defineEffect, num } from '../define';
import type { EffectDef, PassDef } from '../types';

// ---------------------------------------------------------------------------------------------------------------------
// Shared building blocks for the light effects.
//
// Weakness fixed from the prototype: bloom, rays and streaks no longer add a fixed amount of energy per bright pixel.
// The highlight threshold adapts to the frame (a 1-pixel statistics pass gives the mean luminance), so a bright sky
// does not count as a light source, and the result is soft-clipped so it can never wash the picture out.
// ---------------------------------------------------------------------------------------------------------------------

/** 1x1 pass: mean and maximum luminance of the frame, sampled on a 16x16 grid. */
const STATS: PassDef = {
  id: 'stats',
  size: [1, 1],
  frag: `uniform sampler2D uSrc;
void main(){
  float s = 0.0; float mx = 0.0;
  for (int j = 0; j < 16; j++) for (int i = 0; i < 16; i++) { vec3 c = texture(uSrc, (vec2(float(i), float(j)) + 0.5) / 16.0).rgb; float l = mix(lum(c), max(c.r, max(c.g, c.b)), 0.25); s += l; mx = max(mx, l); }
  o = vec4(s / 256.0, mx, 0.0, 1.0);
}`,
};

/** GLSL: how far above the frame-adaptive threshold a pixel is, 0..1 (soft knee). Needs `stats` in scope. */
const ADAPTIVE = `
float hot(vec3 c, float userThreshold, vec2 stats){
  float l = mix(lum(c), max(c.r, max(c.g, c.b)), 0.25); // luminance first: a warm sky saturates the red channel long before it is bright
  float thr = clamp(max(userThreshold * mix(0.45, 1.0, smoothstep(0.02, 0.35, stats.x)), stats.x * 1.55 + 0.1), 0.0, 0.98);
  float knee = 0.06 + 0.1 * (1.0 - thr);
  float soft = clamp((l - thr + knee) / (2.0 * knee), 0.0, 1.0);
  return soft * soft * clamp((l - thr + knee) / max(1.0 - thr + knee, 0.05), 0.0, 1.5);
}`;

const BRIGHT = (scale: number): PassDef => ({
  id: 'bright',
  scale, mips: true,
  inputs: { uSrc: 'input', uStats: 'stats' },
  frag: `uniform sampler2D uSrc; uniform sampler2D uStats; ${ADAPTIVE}
void main(){
  vec2 st = texture(uStats, vec2(0.5)).xy; vec2 px = 0.75 / uRes;
  vec3 c = vec3(0.0);
  // Threshold before downsampling so subpixel lights retain their energy.
  for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) {
    vec3 tap = textureLod(uSrc, vUv + vec2(x, y) * px * 0.333333, 0.0).rgb;
    c += tap * hot(tap, uThreshold, st) * 0.25;
  }
  // Auto-exposure: in a dark frame a few small lights should still glow, so their energy is lifted in proportion to how dark the frame is.
  float lift = clamp(0.18 / (st.x + 0.015), 0.12, 12.0);
  o = vec4(c * lift, 1.0);
}`,
});

const DOWN = (id: string, from: string, scale: number): PassDef => ({
  id, scale, inputs: { uSrc: from },
  frag: `uniform sampler2D uSrc;
void main(){
  vec2 px = 1.0 / vec2(textureSize(uSrc, 0)); vec2 uv = vUv;
  vec3 a = texture(uSrc, uv + px * vec2(-2.0, 2.0)).rgb, b = texture(uSrc, uv + px * vec2(0.0, 2.0)).rgb, c = texture(uSrc, uv + px * vec2(2.0, 2.0)).rgb;
  vec3 d = texture(uSrc, uv + px * vec2(-2.0, 0.0)).rgb, e = texture(uSrc, uv).rgb, f = texture(uSrc, uv + px * vec2(2.0, 0.0)).rgb;
  vec3 g = texture(uSrc, uv + px * vec2(-2.0, -2.0)).rgb, h = texture(uSrc, uv + px * vec2(0.0, -2.0)).rgb, i = texture(uSrc, uv + px * vec2(2.0, -2.0)).rgb;
  vec3 j = texture(uSrc, uv + px * vec2(-1.0, 1.0)).rgb, k = texture(uSrc, uv + px * vec2(1.0, 1.0)).rgb, l = texture(uSrc, uv + px * vec2(-1.0, -1.0)).rgb, m = texture(uSrc, uv + px * vec2(1.0, -1.0)).rgb;
  o = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
}`,
});

const UP = (id: string, from: string, hi: string, scale: number): PassDef => ({
  id, scale, inputs: { uSrc: from, uHi: hi },
  uniforms: ({ params }) => ({ uTapScale: 0.6 + Number(params.radius) * 1.2 }),
  frag: `uniform sampler2D uSrc; uniform sampler2D uHi; uniform float uTapScale;
void main(){
  vec2 px = uTapScale / vec2(textureSize(uSrc, 0)); vec2 uv = vUv;
  vec3 s = texture(uSrc, uv + px * vec2(-1.0, 1.0)).rgb + texture(uSrc, uv + px * vec2(0.0, 1.0)).rgb * 2.0 + texture(uSrc, uv + px * vec2(1.0, 1.0)).rgb
         + texture(uSrc, uv + px * vec2(-1.0, 0.0)).rgb * 2.0 + texture(uSrc, uv).rgb * 4.0 + texture(uSrc, uv + px * vec2(1.0, 0.0)).rgb * 2.0
         + texture(uSrc, uv + px * vec2(-1.0, -1.0)).rgb + texture(uSrc, uv + px * vec2(0.0, -1.0)).rgb * 2.0 + texture(uSrc, uv + px * vec2(1.0, -1.0)).rgb;
  o = vec4(s / 16.0 + texture(uHi, uv).rgb, 1.0);
}`,
});

/** Adds a glow to the frame without clipping: less is added where the frame is already hot, then highlights roll off. */
const ADD_GLOW = `
vec3 addGlow(vec3 c, vec3 glow){
  glow *= 1.0 - 0.55 * smoothstep(0.65, 1.3, lum(c));
  return c + max(vec3(0.0), vec3(1.0) - c) * (1.0 - exp(-max(glow, 0.0)));
}`;

export const LIGHT_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'bloom', label: 'Bloom', category: 'Light', cost: 3,
    description: 'Soft glow around the brightest lights. The threshold adapts to the frame, so bright skies do not wash out.',
    reactive: true,
    params: [
      num('intensity', 'Intensity', 0.7, 0, 3),
      num('threshold', 'Threshold', 0.6, 0, 0.95),
      num('radius', 'Radius', 0.6, 0, 1),
      color('tint', 'Tint', '#ffe9d2'),
    ],
    passes: [
      STATS, BRIGHT(0.5),
      DOWN('d1', 'bright', 0.25), DOWN('d2', 'd1', 0.125), DOWN('d3', 'd2', 0.0625), DOWN('d4', 'd3', 0.03125),
      UP('u3', 'd4', 'd3', 0.0625), UP('u2', 'u3', 'd2', 0.125), UP('u1', 'u2', 'd1', 0.25), UP('u0', 'u1', 'bright', 0.5),
      {
        id: 'compose', inputs: { uSrc: 'input', uBloom: 'u0' },
        uniforms: ({ params }) => ({ uGain: 0.5 * Number(params.intensity) }),
        frag: `uniform sampler2D uSrc; uniform sampler2D uBloom; uniform float uGain; ${ADD_GLOW}
void main(){
  vec3 c = texture(uSrc, vUv).rgb;
  // Compressive curve: a faint halo around a tiny light shows up, a huge bright area saturates instead of washing out.
  vec3 glow = (1.0 - exp(-texture(uBloom, vUv).rgb * 4.0)) * uTint * uGain * uAmount * (1.0 + uBass * 0.9 + uBeat * 0.5);
  o = vec4(addGlow(c, glow), 1.0);
}`,
      },
    ],
  }),

  defineEffect({
    id: 'godRays', label: 'God Rays', category: 'Light', cost: 3,
    description: 'Light shafts radiating from the brightest area. The light source is found automatically in every frame.',
    reactive: true,
    params: [
      num('intensity', 'Intensity', 0.8, 0, 2),
      num('length', 'Length', 0.85, 0.2, 1.2),
      num('decay', 'Falloff', 0.5, 0, 1),
      num('threshold', 'Threshold', 0.65, 0, 0.95),
      color('tint', 'Tint', '#ffd9a8'),
      num('lightX', 'Light X (manual)', 0.5, 0, 1, 0.01, { help: 'Only used when Auto locate is off.' }),
      num('lightY', 'Light Y (manual)', 1.1, -0.2, 1.4, 0.01),
      num('autoLight', 'Auto locate', 1, 0, 1, 1, { help: '1 finds the brightest region itself; 0 uses the manual position.' }),
    ],
    passes: [
      STATS,
      {
        // Brightness-weighted centroid, kept as (w*u, w*v, w, 1) and averaged by the mip chain: no CPU readback, so it
        // works the same for a still, a video and a generated world, and a frame stays a pure function of its input.
        id: 'loc', size: [96, 54], mips: true, inputs: { uSrc: 'input', uStats: 'stats' },
        frag: `uniform sampler2D uSrc; uniform sampler2D uStats; ${ADAPTIVE}
void main(){
  vec2 st = texture(uStats, vec2(0.5)).xy; vec2 px = 4.0 / uRes;
  vec3 c = (texture(uSrc, vUv + px * vec2(-1.0, 1.0)).rgb + texture(uSrc, vUv + px * vec2(1.0, 1.0)).rgb + texture(uSrc, vUv + px * vec2(-1.0, -1.0)).rgb + texture(uSrc, vUv + px * vec2(1.0, -1.0)).rgb) * 0.25;
  float w = hot(c, uThreshold, st); w *= w;
  o = vec4(vUv * w, w, 1.0);
}`,
      },
      BRIGHT(0.5),
      {
        id: 'rays', scale: 0.5, inputs: { uSrc: 'bright', uLoc: 'loc' },
        frag: `uniform sampler2D uSrc; uniform sampler2D uLoc;
void main(){
  vec4 L = textureLod(uLoc, vec2(0.5), 6.0);
  vec2 light = uAutoLight > 0.5 ? (L.z > 0.0004 ? L.xy / L.z : vec2(0.5, 1.15)) : vec2(uLightX, uLightY);
  float mass = 1.0 / (1.0 + 10.0 * L.z) * 1.1; // a frame full of light (a bright sky) is not a point source
  float decay = mix(0.992, 0.93, uDecay);
  vec2 d = (light - vUv) * uLength / 48.0;
  vec2 p = vUv + d * (h2(ivec2(gl_FragCoord.xy)) * 0.9);
  vec3 acc = vec3(0.0); float illum = 1.0;
  for (int i = 0; i < 48; i++) { p += d; acc += textureLod(uSrc, p, 1.0).rgb * illum; illum *= decay; }
  float fade = 1.0 - smoothstep(0.2, 1.3, length((vUv - light) * vec2(asp(), 1.0)));
  o = vec4(acc / 48.0 * (0.4 + 0.6 * fade) * mass, 1.0);
}`,
      },
      {
        id: 'compose', inputs: { uSrc: 'input', uRays: 'rays' },
        frag: `uniform sampler2D uSrc; uniform sampler2D uRays; ${ADD_GLOW}
void main(){
  vec3 c = texture(uSrc, vUv).rgb;
  vec3 glow = texture(uRays, vUv).rgb * uTint * uIntensity * 4.5 * uAmount * (1.0 + uBeat * 0.6 + uBass * 0.4);
  o = vec4(addGlow(c, glow), 1.0);
}`,
      },
    ],
  }),

  defineEffect({
    id: 'streak', label: 'Anamorphic Streak', category: 'Light', cost: 2,
    description: 'Horizontal blue lens streaks off the bright lights, like an anamorphic cinema lens.',
    reactive: true,
    params: [
      num('intensity', 'Intensity', 0.8, 0, 2),
      num('length', 'Length', 0.6, 0.1, 1),
      num('threshold', 'Threshold', 0.65, 0, 0.95),
      color('tint', 'Tint', '#6fa8ff'),
    ],
    passes: [
      STATS, BRIGHT(0.5),
      {
        id: 'streak', scale: 0.5, inputs: { uSrc: 'bright' },
        frag: `uniform sampler2D uSrc;
void main(){
  vec3 acc = vec3(0.0); float ws = 0.0; float step = (3.0 + uLength * 9.0) / uRes.x;
  for (int i = -24; i <= 24; i++) { float w = exp(-abs(float(i)) * 0.11); acc += texture(uSrc, vUv + vec2(float(i) * step, 0.0)).rgb * w; ws += w; }
  o = vec4(acc / ws, 1.0);
}`,
      },
      {
        id: 'compose', inputs: { uSrc: 'input', uStreak: 'streak' },
        frag: `uniform sampler2D uSrc; uniform sampler2D uStreak; ${ADD_GLOW}
void main(){
  vec3 c = texture(uSrc, vUv).rgb;
  vec3 glow = texture(uStreak, vUv).rgb * uTint * uIntensity * 1.1 * uAmount * (1.0 + uBeat * 0.7);
  o = vec4(addGlow(c, glow), 1.0);
}`,
      },
    ],
  }),

  defineEffect({
    id: 'lightLeak', label: 'Light Leak', category: 'Light', cost: 1,
    description: 'Warm analog film leaks drifting across the frame.',
    reactive: true,
    params: [
      num('intensity', 'Intensity', 0.7, 0, 1.5),
      num('size', 'Size', 0.6, 0.2, 1),
      num('speed', 'Drift speed', 0.5, 0, 2),
      color('colorA', 'Color A', '#ff7a2e'),
      color('colorB', 'Color B', '#ff2f78'),
    ],
    passes: [{
      id: 'leak',
      frag: `uniform sampler2D uSrc;
void main(){
  vec3 c = texture(uSrc, vUv).rgb; vec2 p = vUv * vec2(asp(), 1.0); float t = uTime * uSpeed * 0.25;
  vec2 a = vec2(asp() * (0.5 + 0.55 * sin(t * 0.7 + 1.0)), 0.5 + 0.5 * cos(t * 0.55));
  vec2 b = vec2(asp() * (0.5 + 0.5 * cos(t * 0.43 + 2.0)), 0.5 + 0.55 * sin(t * 0.61 + 4.0));
  float r = mix(0.35, 1.1, uSize);
  float la = exp(-dot(p - a, p - a) / (r * r * 0.5)); float lb = exp(-dot(p - b, p - b) / (r * r * 0.4));
  vec3 leak = uColorA * la + uColorB * lb;
  float flick = 0.85 + 0.15 * sin(uTime * 7.0) + uBeat * 0.35 + uBass * 0.2;
  leak *= uIntensity * flick * uAmount;
  o = vec4(1.0 - (1.0 - c) * (1.0 - clamp(leak, 0.0, 1.0)), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'vignette', label: 'Vignette', category: 'Light', cost: 1,
    description: 'Darkens (or tints) the edges of the frame.',
    reactive: true,
    params: [
      num('strength', 'Strength', 0.55, 0, 1),
      num('size', 'Size', 0.45, 0.1, 1),
      num('softness', 'Softness', 0.6, 0.05, 1),
      num('roundness', 'Roundness', 0.5, 0, 1),
      color('tint', 'Color', '#000000'),
    ],
    passes: [{
      id: 'vignette',
      frag: `uniform sampler2D uSrc;
void main(){
  vec3 c = texture(uSrc, vUv).rgb; vec2 v = (vUv - 0.5) * vec2(mix(1.0, asp(), uRoundness), 1.0) * 2.0;
  float d = length(v) * (1.0 - uBeat * 0.05);
  float k = smoothstep(uSize * 1.6, uSize * 1.6 + 0.2 + uSoftness * 1.2, d);
  o = vec4(mix(c, uTint, k * uStrength * uAmount), 1.0);
}`,
    }],
  }),
];
