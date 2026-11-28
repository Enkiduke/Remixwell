import { color, defineEffect, num, select } from '../define';
import { NOISE } from '../shaders/common';
import type { EffectDef } from '../types';

/**
 * Weather particles. A hash-grid field in three depth layers: each cell may hold one particle, the grid scrolls with
 * time, and every particle is a pure function of (cell id, time). No state, no random numbers, so the sky is identical
 * at any frame rate and in any render order.
 */
const WEATHER = `uniform sampler2D uSrc;
const float GS[3] = float[3](1.7, 1.15, 0.8);
const float SPD[3] = float[3](0.55, 0.8, 1.0);
const float SZ[3] = float[3](0.62, 0.82, 1.0);
const float AL[3] = float[3](0.5, 0.78, 1.0);
void main(){
  vec3 src = texture(uSrc, vUv).rgb; int m = int(uMode + 0.5);
  vec2 mot = vec2(0.0, 0.0); vec2 grid = vec2(30.0); float r0 = 0.1; float shape = 0.0; float glowMode = 0.0; float soft = 0.5; float dens = 0.45;
  if (m == 0) { mot = vec2(0.012, 0.016); grid = vec2(44.0); r0 = 0.07; soft = 0.95; glowMode = 1.0; dens = 0.55; }
  else if (m == 1) { mot = vec2(-0.06, -1.15); grid = vec2(64.0, 14.0); r0 = 0.05; shape = 1.0; dens = 0.6; }
  else if (m == 2) { mot = vec2(0.02, -0.11); grid = vec2(26.0); r0 = 0.16; soft = 0.55; dens = 0.5; }
  else if (m == 3) { mot = vec2(0.025, 0.2); grid = vec2(26.0); r0 = 0.1; soft = 0.9; glowMode = 1.0; dens = 0.4; }
  else if (m == 4) { mot = vec2(0.02, -0.05); grid = vec2(32.0); r0 = 0.09; soft = 0.35; dens = 0.45; }
  else if (m == 5) { mot = vec2(0.07, -0.1); grid = vec2(12.0); r0 = 0.22; shape = 2.0; dens = 0.4; }
  else if (m == 6) { mot = vec2(0.012, 0.022); grid = vec2(30.0); r0 = 0.12; soft = 0.97; glowMode = 1.0; dens = 0.5; }
  else if (m == 7) { mot = vec2(0.012, 0.02); grid = vec2(11.0); r0 = 0.1; soft = 0.97; shape = 5.0; glowMode = 1.0; dens = 0.35; }
  else if (m == 8) { mot = vec2(0.03, -0.26); grid = vec2(15.0); r0 = 0.16; shape = 2.0; dens = 0.5; }
  else if (m == 9) { mot = vec2(0.0, 0.15); grid = vec2(12.0); r0 = 0.3; shape = 3.0; dens = 0.3; }
  else if (m == 10) { mot = vec2(0.22, 0.75); grid = vec2(40.0, 11.0); r0 = 0.05; shape = 1.0; glowMode = 1.0; dens = 0.4; }
  else { mot = vec2(0.003, 0.0); grid = vec2(42.0); r0 = 0.08; shape = 4.0; glowMode = 1.0; dens = 0.4; }
  float density = clamp(dens * (0.25 + 1.6 * uDensity), 0.0, 0.95);
  vec2 wind = vec2(uWind * 0.12, 0.0);
  vec4 acc = vec4(0.0); vec2 uv2 = vec2(vUv.x * asp(), vUv.y);
  for (int L = 0; L < 3; L++) {
    if (float(L) >= uLayers - 0.5) break;
    float fl = float(L);
    vec2 p = uv2 - (mot * SPD[L] * uSpeed + wind * SPD[L]) * uTime + vec2(fl * 7.13, fl * 3.71) + seedOffset() * 0.01;
    vec2 gp = p * grid * GS[L]; ivec2 id = ivec2(floor(gp)); vec2 f = fract(gp);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec2 cid = id + ivec2(i, j); float h = h3(ivec3(cid, 11 + L));
      if (h > density) continue;
      float h2v = h3(ivec3(cid, 21 + L)), h3v = h3(ivec3(cid, 31 + L)), h4 = h3(ivec3(cid, 41 + L));
      vec2 c = 0.5 + (vec2(h2v, h3v) - 0.5) * 0.7;
      float t = uTime;
      c.x += sin(t * (0.5 + h4) + h * TAU) * (shape == 5.0 ? 0.3 : (shape == 3.0 || shape == 2.0) ? 0.22 : 0.06);
      if (shape == 5.0) c.y += cos(t * (0.4 + h2v) + h3v * TAU) * 0.3;
      vec2 d = vec2(float(i), float(j)) + c - f;
      float r = r0 * SZ[L] * uSize * (0.65 + 0.7 * h4) * (1.0 + uBeat * uKick * 0.6);
      float a = 0.0; vec3 pc = mix(mix(uColorA, uColorB, step(0.34, h3v)), uColorC, step(0.67, h4));
      if (shape == 0.0) { a = smoothstep(r, r * (1.0 - soft), length(d)); if (glowMode > 0.5) a = exp(-dot(d, d) / (r * r * 1.4)) * 0.8; }
      else if (shape == 1.0) {
        vec2 tdir = normalize(vec2(-mot.x * 0.4, 1.0)); float len = (m == 1 ? 0.9 : 0.6) * (0.6 + 0.8 * h4);
        vec2 q = -d; float tt = clamp(dot(q, tdir), 0.0, len); float dist = length((q - tdir * tt) * vec2(1.0, 1.0));
        float w = r * (m == 1 ? 0.5 : 0.7); a = smoothstep(w, 0.0, dist) * (1.0 - tt / len) * (m == 1 ? 0.7 : 1.4);
      } else if (shape == 2.0) {
        float ang = t * (0.6 + h2v) * (h4 > 0.5 ? 1.0 : -1.0) + h * TAU; float flap = abs(cos(t * (1.1 + h3v) + h4 * TAU));
        vec2 q = rot(ang) * (-d); q.y /= max(flap, 0.2); vec2 b = abs(q) - vec2(r, r * (m == 5 ? 0.62 : 0.4));
        a = smoothstep(0.03, 0.0, max(b.x, b.y)) * (0.55 + 0.45 * flap);
        if (m == 8) pc = hsv(h3v, 0.75, 1.0) * 0.5 + pc * 0.5;
      } else if (shape == 3.0) {
        float len = length(d); a = smoothstep(0.05, 0.0, abs(len - r)) * 0.9 + 0.12 * smoothstep(r, 0.0, len) + smoothstep(r * 0.2, 0.0, length(d - vec2(-0.35, 0.35) * r)) * 0.8;
      } else if (shape == 4.0) {
        float tw = 0.4 + 0.6 * (0.5 + 0.5 * sin(t * (0.8 + 2.4 * h2v) + h * TAU)); float len = length(d);
        a = (exp(-len * len / (r * r * 0.5)) + 0.5 * exp(-abs(d.x) * 38.0 / (r * 8.0)) * exp(-abs(d.y) * 7.0 / (r * 8.0)) * step(0.7, h4) + 0.5 * exp(-abs(d.y) * 38.0 / (r * 8.0)) * exp(-abs(d.x) * 7.0 / (r * 8.0)) * step(0.7, h4)) * tw;
      } else {
        float blink = pow(0.5 + 0.5 * sin(t * (0.7 + 1.6 * h2v) + h3v * TAU), 3.0); float len = length(d);
        a = exp(-len * len / (r * r * 1.3)) * (0.15 + blink);
      }
      if (m == 3) a *= 0.65 + 0.35 * sin(t * (6.0 + 8.0 * h2v) + h * 20.0);
      a *= AL[L] * (0.55 + 0.45 * h4);
      acc += vec4(pc * a, a) * (1.0 - min(acc.a, 1.0));
    }
  }
  vec3 col;
  if (glowMode > 0.5) { vec3 g = acc.rgb * uAmount * (1.0 + uHigh * 0.5); col = 1.0 - (1.0 - src) * (1.0 - clamp(g, 0.0, 1.0)); col += g * 0.15; }
  else col = mix(src, acc.a > 0.001 ? acc.rgb / acc.a : src, clamp(acc.a * uAmount, 0.0, 1.0));
  o = vec4(col, 1.0);
}`;

export const ATMOSPHERE_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'weather', label: 'Weather & Particles', category: 'Atmosphere', cost: 2,
    description: 'Rain, snow, embers, fireflies, petals, confetti, bubbles and more, in three depth layers.',
    reactive: true,
    params: [
      select('mode', 'Type', 'snow', [
        ['dust', 'Dust'], ['rain', 'Rain'], ['snow', 'Snow'], ['embers', 'Embers'], ['ash', 'Ash'], ['petals', 'Petals'],
        ['pollen', 'Pollen'], ['fireflies', 'Fireflies'], ['confetti', 'Confetti'], ['bubbles', 'Bubbles'], ['sparks', 'Sparks'], ['stars', 'Stars'],
      ]),
      num('density', 'Density', 0.3, 0, 1),
      num('size', 'Size', 1, 0.4, 2.2),
      num('speed', 'Speed', 1, 0, 3),
      num('wind', 'Wind', 0, -1, 1),
      num('layers', 'Depth layers', 3, 1, 3, 1),
      num('kick', 'Beat kick', 0.4, 0, 1),
      color('colorA', 'Color A', '#ffffff'),
      color('colorB', 'Color B', '#bfe3ff'),
      color('colorC', 'Color C', '#ffd2f0'),
    ],
    passes: [{ id: 'weather', frag: `${NOISE}\n${WEATHER}` }],
  }),

  defineEffect({
    id: 'veil', label: 'Fog, Smoke & Frost', category: 'Atmosphere', cost: 2,
    description: 'Drifting mist, billowing smoke, a creeping frost border or a soft haze.',
    reactive: true,
    params: [
      select('mode', 'Type', 'mist', [['mist', 'Ground mist'], ['smoke', 'Smoke'], ['frost', 'Frost'], ['haze', 'Haze']]),
      num('density', 'Density', 0.55, 0, 1),
      num('scale', 'Scale', 1, 0.3, 3),
      num('speed', 'Speed', 0.5, 0, 2),
      num('height', 'Height', 0.55, 0.1, 1, 0.01, { help: 'How high the mist rises (mist only).' }),
      color('tint', 'Color', '#cfe3ee'),
    ],
    passes: [{
      id: 'veil',
      frag: `uniform sampler2D uSrc; ${NOISE}
vec3 crystal(vec2 p){
  vec2 ip = floor(p), fp = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 id = ivec2(ip) + ivec2(i, j); vec2 r = vec2(h3(ivec3(id, 1)), h3(ivec3(id, 2)));
    float d = length(vec2(float(i), float(j)) + r - fp);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec3(d2 - d1, d1, 0.0);
}
void main(){
  vec3 src = texture(uSrc, vUv).rgb; vec2 p = vec2(vUv.x * asp(), vUv.y) * uScale + seedOffset() * 0.02; float t = uTime * uSpeed * 0.12;
  int m = int(uMode + 0.5); vec3 col = src;
  if (m == 0) {
    float n = fbm(p * vec2(1.4, 2.4) + vec2(t, 0.0), t * 3.0, 0); float n2 = fbm(p * vec2(3.0, 5.0) - vec2(t * 1.7, 0.0), t * 4.0, 0);
    float h = smoothstep(uHeight, 0.0, vUv.y); float dn = clamp((n * 0.7 + n2 * 0.4 - 0.25) * 2.0, 0.0, 1.0) * h;
    col = mix(src, uTint * (0.55 + 0.45 * lum(src) + 0.2), clamp(dn * uDensity * 1.3 * (1.0 + uBass * 0.3), 0.0, 0.92) * uAmount);
  } else if (m == 1) {
    vec2 q = vec2(fbm(p * 1.1 + vec2(0.0, t * 2.0), t, 0), fbm(p * 1.1 + vec2(5.2, 1.3), t + 1.7, 0));
    float n = fbm(p * 1.3 + 2.4 * q, t * 1.5, 0); float dn = smoothstep(0.3, 0.85, n) * uDensity * 1.4;
    vec3 sm = mix(uTint * 0.18, uTint * 0.8, smoothstep(0.35, 0.9, n));
    col = mix(src, sm, clamp(dn * (1.0 + uBass * 0.3), 0.0, 0.95) * uAmount);
  } else if (m == 2) {
    vec2 c = (vUv - 0.5) * vec2(asp(), 1.0); float edge = smoothstep(0.1, 0.95, length(c * vec2(0.8, 1.1)) * (1.2 - uDensity * 0.6));
    vec3 cr = crystal(vUv * vec2(asp(), 1.0) * 26.0 * uScale); float ice = smoothstep(0.35, 0.0, cr.x) * 0.5 + (fbm(p * 6.0, 0.0, 0) - 0.5) * 0.6;
    float cover = clamp(edge * 1.4 * uDensity + ice * edge * 0.9, 0.0, 1.0);
    vec2 dv = (vec2(fbm(p * 9.0, 0.0, 0), fbm(p * 9.0 + 3.0, 0.0, 0)) - 0.5) * 0.03 * edge * uDensity;
    vec3 base = texture(uSrc, vUv + dv).rgb; col = mix(base, uTint * (0.85 + 0.3 * ice), clamp(cover * 0.8, 0.0, 0.95) * uAmount);
    col += smoothstep(0.1, 0.0, cr.x) * edge * uDensity * 0.25 * uAmount;
  } else {
    float n = fbm(p * 0.8 + vec2(t, t * 0.6), t * 2.0, 0); vec3 hz = uTint * (0.6 + 0.8 * n);
    col = mix(src, src * (1.0 - uDensity * 0.35) + hz * uDensity * 0.45, uAmount);
    col += (src - lum(src)) * 0.0;
  }
  o = vec4(col, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'rain', label: 'Rain on Glass', category: 'Atmosphere', cost: 3,
    description: 'Water drops and trails on a fogged window; each drop refracts what is behind it.',
    reactive: true,
    params: [
      num('drops', 'Drop amount', 0.6, 0, 1),
      num('size', 'Drop size', 1, 0.5, 2),
      num('speed', 'Slide speed', 1, 0.2, 3),
      num('trail', 'Trails', 0.6, 0, 1),
      num('fog', 'Fogged glass', 0.7, 0, 1),
      num('refraction', 'Refraction', 0.8, 0, 1.5),
    ],
    passes: [
      { id: 'copy', mips: true, frag: 'uniform sampler2D uSrc; void main(){ o = texture(uSrc, vUv); }' },
      {
        id: 'rain', inputs: { uSrc: 'copy', uBase: 'input' },
        frag: `uniform sampler2D uSrc; uniform sampler2D uBase;
vec3 drops(vec2 uv, float A){
  vec3 res = vec3(0.0);
  float G = mix(52.0, 24.0, clamp((uSize - 0.5) / 1.5, 0.0, 1.0));
  vec2 g = vec2(uv.x * A, uv.y) * G; ivec2 id = ivec2(floor(g)); vec2 f = fract(g) - 0.5;
  float hh = h2(id); vec2 c = (vec2(h3(ivec3(id, 1)), h3(ivec3(id, 2))) - 0.5) * 0.45; float rad = 0.07 + 0.2 * hh * hh; float on = step(1.0 - 0.7 * uDrops, h3(ivec3(id, 3)));
  vec2 d = (f - c) / rad; float m = on * smoothstep(1.0, 0.85, length(d)); res = vec3(d * m, m);
  float ncol = floor(A * 5.6 * (1.0 + uDrops)); float colw = A / ncol; float cx = floor(uv.x * A / colw);
  for (int k = 0; k < 2; k++) {
    float seed = h2(ivec2(int(cx), k * 17)); float spd = 1.0 + float(int(seed * 2.99)); float ph = fract(uTime * uSpeed / 14.0 * spd + seed * 3.0);
    float py = 1.15 - ph * 1.3; float px = (cx + 0.5 + (h2(ivec2(int(cx), 5 + k)) - 0.5) * 0.5 + sin(ph * TAU * 2.0 + seed * 9.0) * 0.06) * colw;
    vec2 dd = (vec2(uv.x * A, uv.y) - vec2(px, py)); float rr = 0.014 * uSize;
    float head = smoothstep(rr * 1.25, rr * 0.8, length(dd * vec2(1.0, 0.75))) * step(0.55 - 0.5 * uDrops, h2(ivec2(int(cx), 9 + k)));
    float trail = step(py, uv.y) * smoothstep(0.34, 0.0, uv.y - py) * smoothstep(rr * 0.4, rr * 0.12, abs(dd.x)) * uTrail * step(0.55 - 0.5 * uDrops, h2(ivec2(int(cx), 9 + k)));
    float mm = max(head, trail * 0.55); vec2 nn = dd / rr * head; if (mm > res.z) res = vec3(nn * 0.9, mm);
  }
  return res;
}
void main(){
  float A = asp(); vec2 uv = vUv; vec3 dr = drops(uv, A);
  vec3 fog = textureLod(uSrc, uv, 4.7).rgb; vec3 clear = textureLod(uSrc, uv - dr.xy * 0.06 * uRefraction * (1.0 + uBass * 0.3), 0.5).rgb;
  vec3 glass = mix(fog * 0.85 + 0.03, clear, clamp(dr.z, 0.0, 1.0));
  vec3 col = mix(texture(uBase, uv).rgb, mix(texture(uBase, uv).rgb, glass, uFog), uAmount);
  col = mix(col, clear, clamp(dr.z, 0.0, 1.0) * uAmount);
  col += clamp(dr.z, 0.0, 1.0) * pow(max(0.0, dot(normalize(vec3(dr.xy, 0.7)), normalize(vec3(-0.4, 0.6, 0.7)))), 18.0) * 0.5 * uAmount;
  o = vec4(col, 1.0);
}`,
      },
    ],
  }),

  defineEffect({
    id: 'reflect', label: 'Water Reflection', category: 'Atmosphere', cost: 1,
    description: 'The lower part of the frame becomes rippling water that reflects the scene above.',
    reactive: true,
    params: [
      num('horizon', 'Horizon', 0.4, 0.1, 0.9),
      num('ripple', 'Ripples', 0.6, 0, 1.5),
      num('depth', 'Depth fade', 0.6, 0, 1),
      num('sparkle', 'Sparkle', 0.5, 0, 1),
      color('tint', 'Water tint', '#bfd9ff'),
    ],
    passes: [{
      id: 'reflect',
      frag: `uniform sampler2D uSrc; ${NOISE}
void main(){
  float y0 = uHorizon; vec2 uv = vUv; vec3 col = texture(uSrc, uv).rgb;
  if (uv.y < y0) {
    float depth = (y0 - uv.y) / y0; vec2 ru = vec2(uv.x, 2.0 * y0 - uv.y);
    float rip = (vn(vec3(uv.x * 40.0 * asp() * 0.56, uv.y * 140.0 + uTime * 0.8, 0.0), 0) - 0.5) * (0.004 + 0.02 * depth) * uRipple * (1.0 + uBass);
    ru.x += rip * (1.0 + 4.0 * depth); ru.y += rip * 0.5;
    vec3 refl = texture(uSrc, mirrorUv(ru)).rgb;
    float fres = mix(0.85, 0.35, depth * uDepth);
    vec3 water = mix(refl * uTint * 0.8, vec3(0.04, 0.06, 0.12), 1.0 - fres);
    water += pow(max(0.0, vn(vec3(uv.x * 90.0 * asp() * 0.56, uv.y * 400.0 + uTime, 3.0), 0) - 0.6), 2.0) * 3.0 * lum(refl) * uSparkle;
    col = mix(col, water, uAmount);
  }
  col += smoothstep(0.004, 0.0, abs(uv.y - y0)) * 0.15 * uAmount;
  o = vec4(col, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'echo', label: 'Feedback Echo', category: 'Stylize', cost: 2,
    description: 'Video-feedback tunnel: copies of the frame shrink, spin and shift hue into the distance, like a Milkdrop visualizer.',
    reactive: true,
    params: [
      num('taps', 'Echoes', 12, 4, 16, 1),
      num('zoom', 'Zoom per echo', 0.965, 0.9, 1.04, 0.001),
      num('spin', 'Spin per echo', 1.4, -8, 8, 0.1, { unit: '°' }),
      num('decay', 'Fade', 0.86, 0.5, 0.98),
      num('hue', 'Hue shift', 0.12, 0, 0.5),
      num('mix', 'Bright trails', 0.9, 0, 1.5),
    ],
    passes: [{
      id: 'echo',
      frag: `uniform sampler2D uSrc;
// Unrolled video feedback: out = max over k of decay^k * T^k(frame). For a still or slowly changing frame this is the
// same picture a real feedback buffer converges to, but each frame is computed from scratch, so nothing needs to be
// carried between frames or pre-rolled before an export.
void main(){
  vec3 cur = texture(uSrc, vUv).rgb; vec3 acc = cur; float w = 1.0;
  float spin = radians(uSpin) * (1.0 + uBass * 1.5); float zoom = uZoom - uBeat * 0.012;
  for (int k = 1; k < 16; k++) {
    if (float(k) > uTaps) break;
    float fk = float(k); w *= uDecay;
    vec2 p = vUv - 0.5; p.x *= asp(); p = rot(spin * fk) * p * pow(zoom, fk) + vec2(0.0006 * fk, 0.0); p.x /= asp();
    vec3 c = texture(uSrc, p + 0.5).rgb;
    float hs = uHue * fk; c = mix(c, c.gbr, clamp(hs, 0.0, 1.0)); c = mix(c, c.brg, clamp(hs - 1.0, 0.0, 1.0));
    acc = max(acc, c * w * uMix);
  }
  o = vec4(mix(cur, acc, uAmount), 1.0);
}`,
    }],
  }),
];
