import { defineEffect, num, select } from '../define';
import { NOISE } from '../shaders/common';
import type { EffectDef } from '../types';

export const DISTORT_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'liquid', label: 'Liquid Flow', category: 'Distort', cost: 2,
    description: 'Domain-warped noise bends the picture like it is underwater or melting.',
    reactive: true,
    params: [
      num('strength', 'Strength', 0.65, 0, 1.5),
      num('scale', 'Scale', 2.2, 0.6, 6, 0.05),
      num('speed', 'Speed', 0.5, 0, 2),
      num('detail', 'Fine detail', 0.5, 0, 1),
      num('ripple', 'Surface ripple', 0.3, 0, 1),
    ],
    passes: [{
      id: 'liquid',
      frag: `uniform sampler2D uSrc; ${NOISE}
void main(){
  vec2 uv = vUv; vec2 p = uv * vec2(asp(), 1.0) + seedOffset() * 0.01; float t = uTime * uSpeed * 0.7;
  vec2 d = vec2(fbm(p * uScale, t, 0), fbm(p * uScale + vec2(7.3, 2.1), t + 3.1, 0)) - 0.5;
  d += uDetail * (vec2(fbm(p * uScale * 2.3 + 3.7, t * 1.7, 0), fbm(p * uScale * 2.3 + 11.2, t * 1.7 + 1.3, 0)) - 0.5);
  uv += d * (0.03 + 0.03 * uBass) * uStrength * uAmount;
  uv.x += sin(uv.y * 90.0 + uTime * 5.0) * 0.0016 * uRipple * uAmount * (0.4 + uHigh);
  o = texture(uSrc, uv);
}`,
    }],
  }),

  defineEffect({
    id: 'heat', label: 'Heat Shimmer', category: 'Distort', cost: 1,
    description: 'Rising hot-air distortion, strongest near the bottom of the frame.',
    reactive: true,
    params: [
      num('strength', 'Strength', 0.7, 0, 1.5),
      num('scale', 'Scale', 1, 0.3, 3),
      num('speed', 'Rise speed', 0.6, 0, 2),
      num('height', 'Reach', 0.6, 0.1, 1.2, 0.01, { help: 'How far up the frame the haze reaches.' }),
    ],
    passes: [{
      id: 'heat',
      frag: `uniform sampler2D uSrc; ${NOISE}
void main(){
  vec2 uv = vUv; float m = smoothstep(uHeight, 0.0, uv.y) * 0.85 + 0.15;
  float n = vn(vec3(uv.x * 14.0 * uScale * asp() * 0.56, uv.y * 40.0 * uScale - uTime * 2.5 * uSpeed, 0.0), 0) - 0.5;
  float n2 = vn(vec3(uv.x * 31.0 * uScale + 9.0, uv.y * 17.0 * uScale - uTime * 1.7 * uSpeed, 4.0), 0) - 0.5;
  uv += vec2(n * 0.008 + n2 * 0.003, n * 0.0028) * m * uStrength * uAmount * (1.0 + uBass * 0.8);
  o = texture(uSrc, uv);
}`,
    }],
  }),

  defineEffect({
    id: 'swirl', label: 'Swirl & Lens', category: 'Distort', cost: 1,
    description: 'A twisting vortex and a bulging or pinching lens that wander across the picture.',
    reactive: true,
    params: [
      num('twist', 'Twist', 0.55, -1, 1),
      num('lens', 'Lens bulge', 0.3, -1, 1),
      num('radius', 'Radius', 0.55, 0.1, 1),
      num('x', 'Center X', 0.5, 0, 1),
      num('y', 'Center Y', 0.5, 0, 1),
      num('wander', 'Wander', 0.5, 0, 1),
      num('pulse', 'Pulse speed', 0.5, 0, 2),
    ],
    passes: [{
      id: 'swirl',
      frag: `uniform sampler2D uSrc;
void main(){
  float A = asp(); vec2 c = vec2(uX + 0.07 * uWander * sin(uTime * 0.4), uY + 0.06 * uWander * cos(uTime * 0.33));
  vec2 d = (vUv - c) * vec2(A, 1.0); float r = length(d);
  float fall = 1.0 - smoothstep(0.0, uRadius, r);
  float ang = fall * fall * uTwist * (2.0 + 1.0 * sin(uTime * uPulse) + 1.5 * uBass) * uAmount;
  d = rot(ang) * d;
  d *= 1.0 - 0.45 * uLens * uAmount * fall * fall;
  o = texture(uSrc, c + d / vec2(A, 1.0));
}`,
    }],
  }),

  defineEffect({
    id: 'kaleido', label: 'Kaleidoscope', category: 'Distort', cost: 1,
    description: 'Mirror-folds the picture into rotating segments.',
    reactive: true,
    params: [
      num('segments', 'Segments', 8, 2, 16, 1),
      num('spin', 'Spin', 0.4, -2, 2),
      num('zoom', 'Zoom', 1.5, 0.4, 2.5),
      num('x', 'Sample X', 0.5, 0, 1),
      num('y', 'Sample Y', 0.3, 0, 1),
      num('drift', 'Drift', 0.5, 0, 1),
    ],
    passes: [{
      id: 'kaleido',
      frag: `uniform sampler2D uSrc;
void main(){
  float A = asp(); vec2 p = (vUv - 0.5) * vec2(A, 1.0); float r = length(p);
  float seg = TAU / floor(uSegments + 0.5); float a = atan(p.y, p.x) + uTime * uSpin * 0.3;
  a = mod(a, seg); a = abs(a - seg * 0.5);
  vec2 q = r * vec2(cos(a), sin(a));
  q += vec2(0.12 * sin(uTime * 0.31), 0.1 * cos(uTime * 0.27)) * uDrift; q *= (0.85 + 0.12 * uBass + 0.08 * uBeat) / uZoom;
  vec3 col = texture(uSrc, mirrorUv(q / vec2(A, 1.0) * 1.1 + vec2(uX, uY))).rgb;
  o = vec4(mix(texture(uSrc, vUv).rgb, col, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'prism', label: 'Prism Glass', category: 'Distort', cost: 2,
    description: 'Shattered-glass facets refract the picture and split it into spectral colour.',
    reactive: true,
    params: [
      num('facets', 'Facets', 6, 2, 16, 0.5),
      num('refraction', 'Refraction', 0.6, 0, 1.5),
      num('dispersion', 'Dispersion', 0.6, 0, 1.5),
      num('shine', 'Edge shine', 0.3, 0, 1),
      num('spin', 'Facet drift', 0.3, 0, 2),
    ],
    passes: [{
      id: 'prism',
      frag: `uniform sampler2D uSrc;
vec3 facet(vec2 p, float t){
  vec2 ip = floor(p), fp = fract(p); float d1 = 8.0, d2 = 8.0; vec2 best = vec2(0.0); float bid = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 id = ivec2(ip) + ivec2(i, j); vec2 r = vec2(h3(ivec3(id, 1)), h3(ivec3(id, 2)));
    vec2 pt = vec2(float(i), float(j)) + 0.5 + 0.38 * vec2(sin(t * 0.4 + r.x * TAU), cos(t * 0.33 + r.y * TAU)); float d = length(pt - fp);
    if (d < d1) { d2 = d1; d1 = d; best = r; bid = h3(ivec3(id, 3)); } else if (d < d2) d2 = d;
  }
  return vec3(rot(bid * TAU + t * 0.1) * (best - 0.5) * 2.0, d2 - d1);
}
void main(){
  vec2 p = vUv * vec2(asp(), 1.0) * uFacets; vec3 f = facet(p, uTime * uSpin);
  vec2 off = f.xy * 0.03 * uRefraction * uAmount * (1.0 + uBass * 0.6);
  float disp = uDispersion * uAmount * (0.012 + uHigh * 0.02);
  vec3 col = vec3(texture(uSrc, vUv + off * (1.0 + disp * 12.0)).r, texture(uSrc, vUv + off).g, texture(uSrc, vUv + off * (1.0 - disp * 12.0)).b);
  float edge = smoothstep(0.1, 0.0, f.z);
  col += edge * uShine * 0.35 * vec3(0.8, 0.9, 1.0) * uAmount * (0.6 + 0.4 * sin(uTime + f.x * 3.0));
  o = vec4(col, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'glitch', label: 'Glitch', category: 'Distort', cost: 1,
    description: 'Displaced blocks, tearing scanlines, colour splits and data-corruption flashes.',
    reactive: true,
    params: [
      num('blocks', 'Block shift', 0.6, 0, 1),
      num('tear', 'Line tear', 0.5, 0, 1),
      num('split', 'RGB split', 0.5, 0, 1),
      num('corrupt', 'Corruption', 0.4, 0, 1),
      num('rate', 'Update rate', 14, 2, 30, 1, { unit: 'fps' }),
      num('onBeat', 'Beat-triggered', 0.5, 0, 1, 0.01, { help: '0 glitches constantly, 1 only on hits in the music.' }),
    ],
    passes: [{
      id: 'glitch',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 uv = vUv; int t = int(floor(uTime * uRate));
  float gate = mix(1.0, clamp(uBeat * 1.4 + uOnset * 0.8, 0.0, 1.0), uOnBeat) * uAmount;
  vec2 blk = floor(uv * vec2(7.0, 26.0));
  float hh = h3(ivec3(blk, t)); float on = step(1.0 - 0.28 * uBlocks * gate, hh);
  float shift = (h3(ivec3(blk.yx, t + 9)) - 0.5) * 0.24 * on;
  float row = floor(uv.y * 300.0);
  float tear = step(0.985 - 0.04 * uTear, h3(ivec3(int(row), t, 5))) * (h3(ivec3(int(row), t, 6)) - 0.5) * 0.14 * gate * uTear;
  uv.x += shift + tear;
  float split = (0.004 + 0.012 * uHigh) * uSplit * gate * (0.4 + on * 2.0);
  vec3 col = vec3(texture(uSrc, uv + vec2(split, 0.0)).r, texture(uSrc, uv).g, texture(uSrc, uv - vec2(split, 0.0)).b);
  float cb = step(0.993 - 0.02 * uCorrupt, h3(ivec3(floor(uv * vec2(24.0, 14.0)), t + 31))) * gate * uCorrupt;
  col = mix(col, vec3(1.0 - col.g, col.r, col.b * 1.4), cb);
  col += on * 0.05 * hsv(h3(ivec3(blk, 4)), 0.8, 1.0) * uBlocks;
  o = vec4(col, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'wave', label: 'Wave Warp', category: 'Distort', cost: 1,
    description: 'Sine waves or concentric ripples travel through the picture.',
    reactive: true,
    params: [
      select('mode', 'Pattern', 'rows', [['rows', 'Horizontal waves'], ['columns', 'Vertical waves'], ['ripple', 'Concentric ripples']]),
      num('amplitude', 'Amplitude', 0.5, 0, 1.5),
      num('frequency', 'Frequency', 6, 1, 30, 0.5),
      num('speed', 'Speed', 0.6, 0, 3),
    ],
    passes: [{
      id: 'wave',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 uv = vUv; float a = 0.012 * uAmplitude * uAmount * (1.0 + uMid * 1.2 + uBass * 0.6); float m = uMode;
  if (m < 0.5) uv.x += sin(uv.y * uFrequency * TAU + uTime * uSpeed * 2.0) * a;
  else if (m < 1.5) uv.y += sin(uv.x * uFrequency * TAU + uTime * uSpeed * 2.0) * a;
  else { vec2 d = (uv - 0.5) * vec2(asp(), 1.0); float r = length(d); uv += normalize(d + 1e-5) / vec2(asp(), 1.0) * sin(r * uFrequency * TAU - uTime * uSpeed * 3.0) * a * 1.4; }
  o = texture(uSrc, uv);
}`,
    }],
  }),

  defineEffect({
    id: 'mosaic', label: 'Pixel Mosaic', category: 'Stylize', cost: 1,
    description: 'Chunky pixels with optional colour banding and a visible pixel grid.',
    reactive: true,
    params: [
      num('size', 'Pixel size', 10, 2, 80, 1, { unit: 'px' }),
      num('levels', 'Color levels', 0, 0, 16, 1, { help: '0 keeps full colour; 4-8 gives a retro palette.' }),
      num('grid', 'Pixel grid', 0.3, 0, 1),
      num('pulse', 'Beat pulse', 0.3, 0, 1),
    ],
    passes: [{
      id: 'mosaic',
      frag: `uniform sampler2D uSrc;
void main(){
  float cell = max(2.0, uSize * uRes.y / 1080.0 * (1.0 + uPulse * uBeat * 0.8));
  vec2 q = floor(gl_FragCoord.xy / cell); vec2 uv = (q + 0.5) * cell / uRes;
  vec3 c = texture(uSrc, uv).rgb;
  if (uLevels > 1.5) c = floor(c * uLevels + 0.5) / uLevels;
  vec2 f = fract(gl_FragCoord.xy / cell); float g = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  c *= 1.0 - uGrid * 0.55 * smoothstep(0.12, 0.0, g);
  o = vec4(mix(texture(uSrc, vUv).rgb, c, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'mirror', label: 'Mirror & Tiles', category: 'Distort', cost: 1,
    description: 'Mirrors the frame or repeats it as tiles.',
    reactive: true,
    params: [
      select('mode', 'Mode', 'quad', [['mirrorX', 'Mirror left/right'], ['mirrorY', 'Mirror top/bottom'], ['quad', 'Four-way mirror'], ['tiles', 'Mirrored tiles'], ['split', 'Split & drift']]),
      num('count', 'Tiles', 3, 1, 8, 1),
      num('offset', 'Offset', 0.1, 0, 1),
      num('drift', 'Drift', 0.3, 0, 1),
    ],
    passes: [{
      id: 'mirror',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 uv = vUv; float m = uMode; float dr = sin(uTime * 0.5) * 0.05 * uDrift;
  vec2 c = uv - 0.5; c += (uOffset - 0.5) * 0.2;
  if (m < 0.5) { uv.x = 0.5 - abs(uv.x - 0.5 + dr); }
  else if (m < 1.5) { uv.y = 0.5 - abs(uv.y - 0.5 + dr); }
  else if (m < 2.5) { uv = 0.5 - abs(uv - 0.5 + vec2(dr, dr * 0.7)); uv = uv * 0.5 + 0.25 + (uOffset - 0.5) * 0.1; }
  else if (m < 3.5) { vec2 g = uv * floor(uCount + 0.5) + vec2(dr * 4.0, 0.0); uv = mirrorUv(g); uv = mix(vUv, uv, 1.0); }
  else { float s = sign(uv.x - 0.5); uv.x += s * (uOffset * 0.12 + uBeat * 0.03) * -1.0 + sin(uTime + uv.y * 6.0) * dr; }
  o = vec4(mix(texture(uSrc, vUv).rgb, texture(uSrc, uv).rgb, uAmount), 1.0);
}`,
    }],
  }),
];
