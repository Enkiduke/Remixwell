import { color, defineEffect, num, select } from '../define';
import type { EffectDef } from '../types';

export const COLOR_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'grade', label: 'Color Grade', category: 'Color', cost: 1,
    description: 'Exposure, contrast, saturation, white balance and hue, plus a handful of complete looks.',
    reactive: true,
    params: [
      select('look', 'Look', 'none', [
        ['none', 'None'], ['noir', 'Noir'], ['sepia', 'Sepia'], ['bleach', 'Bleach bypass'], ['tealOrange', 'Teal & orange'],
        ['cross', 'Cross process'], ['neon', 'Neon night'], ['faded', 'Faded film'],
      ]),
      num('lookAmount', 'Look strength', 1, 0, 1),
      num('exposure', 'Exposure', 0, -1.5, 1.5, 0.01, { unit: 'EV' }),
      num('contrast', 'Contrast', 1, 0.4, 1.8),
      num('saturation', 'Saturation', 1, 0, 2),
      num('temperature', 'Temperature', 0, -1, 1, 0.01, { help: 'Negative is cooler (blue), positive warmer (orange).' }),
      num('tint', 'Tint', 0, -1, 1, 0.01, { help: 'Negative is greener, positive is magenta.' }),
      num('hue', 'Hue shift', 0, -180, 180, 1, { unit: '°' }),
      num('hueSpeed', 'Hue cycle', 0, 0, 90, 1, { unit: '°/s', help: 'Continuously rotates the hue; the beat nudges it.' }),
      num('fade', 'Fade blacks', 0, 0, 0.4),
    ],
    passes: [{
      id: 'grade',
      frag: `uniform sampler2D uSrc;
vec3 hueRotate(vec3 c, float a){
  float cs = cos(a), sn = sin(a);
  mat3 m = mat3(0.299 + 0.701 * cs + 0.168 * sn, 0.587 - 0.587 * cs + 0.330 * sn, 0.114 - 0.114 * cs - 0.497 * sn,
                0.299 - 0.299 * cs - 0.328 * sn, 0.587 + 0.413 * cs + 0.035 * sn, 0.114 - 0.114 * cs + 0.292 * sn,
                0.299 - 0.300 * cs + 1.250 * sn, 0.587 - 0.588 * cs - 1.050 * sn, 0.114 + 0.886 * cs - 0.203 * sn);
  return clamp(c * m, 0.0, 4.0);
}
vec3 lookOf(int k, vec3 c){
  float l = lum(c);
  if (k == 1) { vec3 g = vec3(l); g = (g - 0.5) * 1.3 + 0.5; return pow(max(g, 0.0), vec3(1.12)) * 1.04; }
  if (k == 2) { vec3 g = vec3(l) * vec3(1.18, 0.96, 0.74) + vec3(0.03, 0.015, 0.0); return mix(g, c * vec3(1.08, 0.97, 0.82), 0.12); }
  if (k == 3) { vec3 g = mix(vec3(l), c, 0.45); g = (g - 0.5) * 1.35 + 0.5; return g * vec3(0.98, 1.0, 1.03); }
  if (k == 4) { vec3 sh = vec3(0.05, 0.28, 0.36), hi = vec3(1.0, 0.64, 0.3); vec3 t = mix(sh, hi, smoothstep(0.1, 0.9, l)); return mix(c, c * t * 2.0 + t * 0.06, 0.62); }
  if (k == 5) { vec3 g = c; g.r = g.r * 1.1 + smoothstep(0.5, 1.0, l) * 0.1; g.g = pow(max(g.g, 0.0), 0.88); g.b = g.b * 0.8 + 0.1 * (1.0 - l); return mix(c, g, 0.85) * vec3(1.0, 1.04, 0.92); }
  if (k == 6) { vec3 g = saturate3(c, 1.55); vec3 sh = vec3(0.4, 0.0, 0.6), hi = vec3(0.0, 0.95, 1.0); g = g * mix(sh * 1.6 + 0.4, hi * 0.9 + 0.5, smoothstep(0.1, 0.8, l)); return (g - 0.5) * 1.15 + 0.5; }
  if (k == 7) { vec3 g = c * 0.88 + 0.07; g = mix(g, g * vec3(1.06, 1.0, 0.9), 0.7); return saturate3(g, 0.85); }
  return c;
}
void main(){
  vec3 src = texture(uSrc, vUv).rgb; vec3 c = src;
  c *= exp2(uExposure);
  c.r *= 1.0 + uTemperature * 0.28; c.b *= 1.0 - uTemperature * 0.28; c.g *= 1.0 - uTint * 0.18; c.rb *= 1.0 + uTint * 0.09;
  c = (c - 0.46) * uContrast + 0.46;
  c = saturate3(c, uSaturation);
  c = mix(c, lookOf(int(uLook + 0.5), c), uLookAmount);
  float h = radians(uHue + uHueSpeed * uTime * (1.0 + uBeat * 0.6));
  if (abs(h) > 0.001) c = hueRotate(c, h);
  c = mix(c, vec3(0.36, 0.37, 0.41), uFade * (1.0 - lum(c)));
  o = vec4(mix(src, max(c, 0.0), uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'gradientMap', label: 'Gradient Map', category: 'Color', cost: 1,
    description: 'Recolours the picture by brightness through a three-colour gradient (duotone, tritone, thermal).',
    reactive: true,
    params: [
      color('colorA', 'Shadows', '#12063a'),
      color('colorB', 'Midtones', '#f2306e'),
      color('colorC', 'Highlights', '#ffe08a'),
      num('contrast', 'Contrast', 1.1, 0.5, 2.2),
      num('bias', 'Bias', 0, -0.4, 0.4),
      num('keep', 'Keep original', 0, 0, 1, 0.01, { help: 'Blends the picture\'s own colour back in.' }),
      num('levels', 'Posterize', 0, 0, 12, 1, { help: '0 is smooth; higher values band the gradient into steps.' }),
    ],
    passes: [{
      id: 'map',
      frag: `uniform sampler2D uSrc;
void main(){
  vec3 c = texture(uSrc, vUv).rgb; float l = clamp((lum(c) - 0.5) * uContrast + 0.5 + uBias + uBass * 0.12, 0.0, 1.0);
  if (uLevels > 1.5) l = floor(l * uLevels) / (uLevels - 1.0);
  l = clamp(l, 0.0, 1.0);
  vec3 g = l < 0.5 ? mix(uColorA, uColorB, l * 2.0) : mix(uColorB, uColorC, (l - 0.5) * 2.0);
  g = mix(g, g * (0.4 + c * 1.2), uKeep);
  o = vec4(mix(c, g, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'chromatic', label: 'Chromatic Aberration', category: 'Color', cost: 1,
    description: 'Splits the colour channels apart, stronger toward the edges like a cheap lens.',
    reactive: true,
    params: [
      num('strength', 'Strength', 0.45, 0, 1),
      num('edge', 'Edge bias', 0.7, 0, 1, 0.01, { help: '0 splits evenly everywhere, 1 only near the frame edges.' }),
      num('angle', 'Direction', 0, 0, 360, 1, { unit: '°', help: 'Used for the straight (non-radial) part of the split.' }),
      num('radial', 'Radial', 1, 0, 1, 0.01, { help: '1 splits outward from the centre, 0 along one direction.' }),
    ],
    passes: [{
      id: 'ca',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 d = vUv - 0.5; float r = length(d * vec2(asp(), 1.0));
  float k = mix(1.0, smoothstep(0.0, 0.8, r), uEdge);
  float s = uStrength * uAmount * (0.012 + uHigh * 0.02 + uBeat * 0.01) * k;
  vec2 dir = mix(vec2(cos(radians(uAngle)), sin(radians(uAngle))) / vec2(asp(), 1.0), normalize(d + 1e-5), uRadial);
  vec3 acc = vec3(0.0); vec3 ws = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float f = float(i) / 6.0; vec3 w = clamp(vec3(1.0 - f * 2.0, 1.0 - abs(f - 0.5) * 2.0, f * 2.0 - 1.0), 0.0, 1.0) + 0.04;
    acc += texture(uSrc, vUv + dir * s * (f - 0.5) * 2.0).rgb * w; ws += w;
  }
  o = vec4(acc / ws, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'film', label: 'Film Stock', category: 'Texture', cost: 2,
    description: 'Grain, halation, split-toned highlights, gate weave, dust and scratches, flicker.',
    reactive: true,
    params: [
      num('grain', 'Grain', 0.4, 0, 1),
      num('grainSize', 'Grain size', 1.2, 0.6, 3, 0.05),
      num('halation', 'Halation', 0.5, 0, 1),
      num('tone', 'Split tone', 0.5, 0, 1),
      num('weave', 'Gate weave', 0.3, 0, 1),
      num('dust', 'Dust', 0.35, 0, 1),
      num('scratches', 'Scratches', 0.2, 0, 1),
      num('flicker', 'Flicker', 0.15, 0, 1),
    ],
    passes: [{
      id: 'film',
      frag: `uniform sampler2D uSrc;
void main(){
  int fr = int(floor(uTime * 24.0));
  vec2 g = (vec2(h1(fr), h1(fr + 77)) - 0.5) * 0.004 * uWeave * uAmount; vec2 uv = vUv + g;
  vec3 c = texture(uSrc, uv).rgb; float l0 = lum(c);
  vec3 hal = vec3(0.0);
  for (int i = 0; i < 8; i++) { float a = float(i) * TAU / 8.0; vec2 d = vec2(cos(a), sin(a)) / uRes * uRes.y; hal += max(texture(uSrc, uv + d * 0.009).rgb - 0.6, 0.0) + max(texture(uSrc, uv + d * 0.02).rgb - 0.66, 0.0); }
  c += hal / 8.0 * vec3(1.0, 0.36, 0.16) * 1.6 * uHalation * uAmount;
  vec3 cc = clamp(c, 0.0, 1.0); c = mix(c, cc * cc * (3.0 - 2.0 * cc) + max(c - 1.0, 0.0), 0.4 * uAmount);
  float l = lum(c); c = mix(c, c * mix(vec3(0.88, 1.0, 1.12), vec3(1.12, 1.0, 0.86), l), 0.55 * uTone * uAmount);
  c *= 1.0 + (h1(fr + 5) - 0.5) * 0.16 * uFlicker * uAmount + uBeat * 0.06 * uFlicker;
  vec2 fc = gl_FragCoord.xy / uGrainSize;
  float gr = h3(ivec3(ivec2(fc), fr)) - 0.5; gr += (h3(ivec3(ivec2(fc * 0.5), fr + 11)) - 0.5) * 0.6;
  c += gr * 0.22 * uGrain * uAmount * (1.0 - abs(l - 0.5) * 1.2);
  // dust: sparse specks that exist for one frame
  float dsc = 46.0; vec2 dp = vec2(vUv.x * asp(), vUv.y) * dsc; ivec2 dc = ivec2(floor(dp));
  float dh = h3(ivec3(dc, fr + 21)); vec2 dpos = vec2(h3(ivec3(dc, fr + 22)), h3(ivec3(dc, fr + 23)));
  float dr = 0.04 + 0.12 * h3(ivec3(dc, fr + 24)); float dust = step(1.0 - 0.012 * uDust, dh) * smoothstep(dr, dr * 0.4, length(fract(dp) - dpos));
  c = mix(c, vec3(0.95, 0.93, 0.88), dust * 0.55 * uAmount);
  // scratches: thin vertical lines that flash for a frame or two
  for (int k = 0; k < 3; k++) {
    float on = step(1.0 - 0.35 * uScratches, h2(ivec2(fr / 2, 40 + k)));
    float x = h2(ivec2(fr / 2, 50 + k)); float len = h2(ivec2(fr / 2, 60 + k));
    float line = smoothstep(0.0016, 0.0, abs(vUv.x - x)) * step(vUv.y, 0.15 + len * 0.85) * step(h2(ivec2(fr / 2, 70 + k)) * 0.5, vUv.y);
    c = mix(c, vec3(0.9, 0.88, 0.8), line * on * 0.55 * uAmount);
  }
  o = vec4(max(c, 0.0), 1.0);
}`,
    }],
  }),
];
