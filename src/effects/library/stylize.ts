import { color, defineEffect, num, select } from '../define';
import { NOISE } from '../shaders/common';
import type { EffectDef } from '../types';

export const STYLIZE_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'halftone', label: 'Halftone', category: 'Stylize', cost: 2,
    description: 'Print-style dot screen: four rotated CMYK ink layers on paper, or a single black screen.',
    reactive: true,
    params: [
      select('mode', 'Ink', 'cmyk', [['cmyk', 'CMYK (four screens)'], ['mono', 'Black only']]),
      num('size', 'Dot spacing', 8, 3, 28, 0.5, { unit: 'px' }),
      num('angle', 'Screen angle', 0, -45, 45, 1, { unit: '°' }),
      num('ink', 'Ink strength', 0.9, 0.3, 1.2),
      num('gain', 'Dot gain', 0.72, 0.4, 1.1),
      color('paper', 'Paper', '#f7f0e0'),
    ],
    passes: [{
      id: 'halftone',
      frag: `uniform sampler2D uSrc;
vec3 cell(vec2 frag, float ang, float size, out float dist){
  mat2 R = rot(ang); vec2 p = R * frag; vec2 c = (floor(p / size) + 0.5) * size; vec2 back = transpose(R) * c;
  dist = length(p - c) / size; return texture(uSrc, back / uRes).rgb;
}
float dotMask(float v, float d, float aa, float gain){ float rad = sqrt(clamp(v, 0.0, 1.0)) * gain; return smoothstep(rad + aa, rad - aa, d); }
void main(){
  float size = uSize * uRes.y / 1080.0 * (1.0 + uBeat * 0.12); vec2 f = gl_FragCoord.xy; float aa = 1.2 / size; float a0 = radians(uAngle);
  float d; vec3 s; vec3 col;
  if (uMode < 0.5) {
    s = cell(f, 0.2618 + a0, size, d); float K0 = 1.0 - max(s.r, max(s.g, s.b)); float c0 = (1.0 - s.r - K0) / max(1.0 - K0, 0.001); float C = dotMask(c0, d, aa, uGain);
    s = cell(f, 1.3090 + a0, size, d); float K1 = 1.0 - max(s.r, max(s.g, s.b)); float m1 = (1.0 - s.g - K1) / max(1.0 - K1, 0.001); float M = dotMask(m1, d, aa, uGain);
    s = cell(f, 0.0 + a0, size, d); float K2 = 1.0 - max(s.r, max(s.g, s.b)); float y2 = (1.0 - s.b - K2) / max(1.0 - K2, 0.001); float Y = dotMask(y2, d, aa, uGain);
    s = cell(f, 0.7854 + a0, size, d); float k3 = 1.0 - max(s.r, max(s.g, s.b)); float K = dotMask(k3, d, aa, uGain * 0.97);
    col = uPaper * (1.0 - vec3(C * uInk, 0.0, 0.0) * 0.92) * (1.0 - vec3(0.0, M * uInk, 0.0) * 0.92) * (1.0 - vec3(0.0, 0.0, Y * uInk) * 0.9) * (1.0 - K * 0.93 * min(uInk, 1.0));
  } else {
    s = cell(f, 0.7854 + a0, size * 0.9, d); float v = 1.0 - lum(s); float K = dotMask(v, d, aa, uGain * 1.05);
    col = uPaper * (1.0 - K * 0.92 * min(uInk, 1.0));
  }
  o = vec4(mix(texture(uSrc, vUv).rgb, col, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'dither', label: 'Bayer Dither', category: 'Stylize', cost: 1,
    description: 'Ordered dithering into a small palette: handheld-console green, 1-bit, CGA, amber, or posterised colour.',
    reactive: true,
    params: [
      select('palette', 'Palette', 'gameboy', [['gameboy', 'Handheld green'], ['mono', '1-bit'], ['cga', 'CGA'], ['amber', 'Amber terminal'], ['color', 'Posterised colour']]),
      num('cell', 'Pixel size', 4, 1, 14, 1, { unit: 'px' }),
      num('spread', 'Dither spread', 0.45, 0, 1),
      num('levels', 'Colour levels', 4, 2, 8, 1, { help: 'Only for the posterised palette.' }),
    ],
    passes: [{
      id: 'dither',
      frag: `uniform sampler2D uSrc;
float bayer(ivec2 p){ int x = p.x & 7; int y = p.y & 7; int xy = x ^ y;
  int v = ((xy & 1) << 5) | ((y & 1) << 4) | (((xy >> 1) & 1) << 3) | (((y >> 1) & 1) << 2) | (((xy >> 2) & 1) << 1) | ((y >> 2) & 1); return float(v) / 64.0; }
void main(){
  float cell = max(1.0, floor(uCell * uRes.y / 1080.0 + 0.5)); vec2 q = floor(gl_FragCoord.xy / cell);
  vec3 src = texture(uSrc, (q + 0.5) * cell / uRes).rgb; float b = bayer(ivec2(q)) - 0.5;
  vec3 c;
  if (uPalette > 3.5) { float lv = floor(uLevels + 0.5); c = floor(clamp(src + b * uSpread * 0.9, 0.0, 0.999) * lv) / (lv - 1.0); }
  else {
    float l = clamp(lum(src) * 1.1 + b * uSpread + uBass * 0.05, 0.0, 0.999);
    if (uPalette < 0.5) { c = l < 0.25 ? vec3(0.059, 0.22, 0.059) : l < 0.5 ? vec3(0.188, 0.384, 0.188) : l < 0.75 ? vec3(0.545, 0.675, 0.059) : vec3(0.608, 0.737, 0.059); }
    else if (uPalette < 1.5) { c = l < 0.5 ? vec3(0.02, 0.02, 0.03) : vec3(0.96, 0.95, 0.92); }
    else if (uPalette < 2.5) { c = l < 0.25 ? vec3(0.0) : l < 0.5 ? vec3(0.0, 0.67, 0.67) : l < 0.75 ? vec3(0.67, 0.0, 0.67) : vec3(1.0); }
    else { c = vec3(1.0, 0.62, 0.12) * (l < 0.2 ? 0.04 : l < 0.45 ? 0.3 : l < 0.7 ? 0.65 : 1.0); }
  }
  o = vec4(mix(texture(uSrc, vUv).rgb, c, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'paint', label: 'Oil Paint', category: 'Stylize', cost: 3,
    description: 'Kuwahara filter: flattens detail into painterly brush-stroke regions while keeping edges.',
    reactive: true,
    params: [
      num('size', 'Brush size', 1.2, 0.5, 2.5),
      num('saturation', 'Color boost', 1.25, 0.6, 1.8),
      num('detail', 'Keep detail', 0.15, 0, 0.6),
    ],
    passes: [{
      id: 'paint',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 px = uSize * (1.0 + uBeat * 0.3) / uRes * (uRes.y / 1080.0); const int R = 4;
  vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0); vec3 s0 = vec3(0.0), s1 = vec3(0.0), s2 = vec3(0.0), s3 = vec3(0.0);
  for (int j = -R; j <= 0; j++) for (int i = -R; i <= 0; i++) { vec3 c = texture(uSrc, vUv + vec2(i, j) * px).rgb; m0 += c; s0 += c * c; }
  for (int j = -R; j <= 0; j++) for (int i = 0; i <= R; i++) { vec3 c = texture(uSrc, vUv + vec2(i, j) * px).rgb; m1 += c; s1 += c * c; }
  for (int j = 0; j <= R; j++) for (int i = 0; i <= R; i++) { vec3 c = texture(uSrc, vUv + vec2(i, j) * px).rgb; m2 += c; s2 += c * c; }
  for (int j = 0; j <= R; j++) for (int i = -R; i <= 0; i++) { vec3 c = texture(uSrc, vUv + vec2(i, j) * px).rgb; m3 += c; s3 += c * c; }
  float n = float((R + 1) * (R + 1)); vec3 res = vec3(0.0); float best = 1e9;
  m0 /= n; s0 = abs(s0 / n - m0 * m0); float v0 = s0.r + s0.g + s0.b; if (v0 < best) { best = v0; res = m0; }
  m1 /= n; s1 = abs(s1 / n - m1 * m1); float v1 = s1.r + s1.g + s1.b; if (v1 < best) { best = v1; res = m1; }
  m2 /= n; s2 = abs(s2 / n - m2 * m2); float v2 = s2.r + s2.g + s2.b; if (v2 < best) { best = v2; res = m2; }
  m3 /= n; s3 = abs(s3 / n - m3 * m3); float v3 = s3.r + s3.g + s3.b; if (v3 < best) { best = v3; res = m3; }
  vec3 src = texture(uSrc, vUv).rgb;
  res = mix(res, src, uDetail); res = saturate3(res, uSaturation);
  o = vec4(mix(src, res, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'edges', label: 'Neon Edges', category: 'Stylize', cost: 1,
    description: 'Edge detection drawn as glowing lines, pencil sketch or blueprint.',
    reactive: true,
    params: [
      select('mode', 'Style', 'neon', [['neon', 'Neon on dark'], ['sketch', 'Pencil sketch'], ['blueprint', 'Blueprint'], ['source', 'Source-colored lines']]),
      num('strength', 'Line strength', 3, 0.5, 8, 0.1),
      num('width', 'Line width', 1.5, 0.6, 4, 0.1, { unit: 'px' }),
      num('base', 'Keep picture', 0.22, 0, 1),
      num('hueSpeed', 'Hue drift', 0.08, 0, 0.5),
    ],
    passes: [{
      id: 'edges',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 px = uWidth * uRes.y / 1080.0 / uRes; float tl = lum(texture(uSrc, vUv + vec2(-px.x, px.y)).rgb), t = lum(texture(uSrc, vUv + vec2(0.0, px.y)).rgb), tr = lum(texture(uSrc, vUv + px).rgb);
  float l = lum(texture(uSrc, vUv + vec2(-px.x, 0.0)).rgb), r = lum(texture(uSrc, vUv + vec2(px.x, 0.0)).rgb);
  float bl = lum(texture(uSrc, vUv - px).rgb), b = lum(texture(uSrc, vUv - vec2(0.0, px.y)).rgb), br = lum(texture(uSrc, vUv + vec2(px.x, -px.y)).rgb);
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br, gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br; float e = clamp(length(vec2(gx, gy)) * uStrength * (1.0 + uBass * 0.4), 0.0, 1.0);
  vec3 src = texture(uSrc, vUv).rgb; vec3 col;
  if (uMode < 0.5) { vec3 neon = hsv(fract(uTime * uHueSpeed + vUv.x * 0.4 + vUv.y * 0.2), 0.75, 1.0); col = src * uBase + neon * e * (1.6 + uBeat); }
  else if (uMode < 1.5) { col = mix(vec3(0.97, 0.95, 0.9), vec3(0.1, 0.1, 0.14), e); col = mix(col, col * (0.6 + 0.8 * src), uBase); }
  else if (uMode < 2.5) { col = mix(vec3(0.05, 0.16, 0.42), vec3(0.85, 0.93, 1.0), e); col += src * uBase * 0.2; }
  else { col = src * uBase + src * e * 2.6; }
  o = vec4(mix(src, col, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'crt', label: 'CRT Monitor', category: 'Stylize', cost: 2,
    description: 'Curved glass, RGB phosphor mask, scanlines, glow and flicker.',
    reactive: true,
    params: [
      num('curve', 'Curvature', 0.5, 0, 1),
      num('mask', 'Phosphor mask', 0.6, 0, 1),
      num('scanlines', 'Scanlines', 0.6, 0, 1),
      num('glow', 'Glow', 0.5, 0, 1),
      num('vignette', 'Corner shading', 0.6, 0, 1),
      num('flicker', 'Flicker', 0.2, 0, 1),
    ],
    passes: [{
      id: 'crt',
      frag: `uniform sampler2D uSrc;
void main(){
  vec2 u = vUv * 2.0 - 1.0; u *= 1.0 + dot(u, u) * 0.12 * uCurve * uAmount; vec2 uv = u * 0.5 + 0.5;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec3 col = texture(uSrc, uv).rgb;
  vec3 glow = vec3(0.0); float gr = 2.5 * uRes.y / 1080.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) glow += texture(uSrc, uv + vec2(float(i), float(j)) * gr / uRes).rgb;
  col += glow / 25.0 * 0.7 * uGlow;
  float px = gl_FragCoord.x; vec3 mask = vec3(0.65); int m = int(mod(px, 3.0)); mask[m] = 1.3; col *= mix(vec3(1.0), mask, 0.65 * uMask * uAmount);
  float sl = 0.5 + 0.5 * sin(gl_FragCoord.y * PI / max(1.0, uRes.y / 540.0)); col *= 1.0 - (1.0 - sl) * 0.5 * uScanlines * uAmount;
  col *= 1.0 + (sin(uTime * 100.0) * 0.06 + uBeat * 0.08) * uFlicker;
  vec2 v = uv - 0.5; col *= mix(1.0, smoothstep(0.85, 0.3, length(v * vec2(1.0, 1.1))), uVignette * uAmount);
  o = vec4(mix(texture(uSrc, vUv).rgb, col * inside, uAmount), 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'vhs', label: 'VHS Tape', category: 'Stylize', cost: 2,
    description: 'Tape colour bleed, tracking band, line jitter, head-switching noise and soft analog contrast.',
    reactive: true,
    params: [
      num('bleed', 'Color bleed', 0.8, 0, 1),
      num('jitter', 'Line jitter', 0.5, 0, 1),
      num('tracking', 'Tracking band', 0.6, 0, 1),
      num('noise', 'Tape noise', 0.5, 0, 1),
      num('headswitch', 'Head switching', 0.6, 0, 1),
      num('softness', 'Softness', 0.5, 0, 1),
    ],
    passes: [{
      id: 'vhs',
      frag: `uniform sampler2D uSrc; ${NOISE}
vec3 yiq(vec3 c){ return vec3(dot(c, vec3(0.299, 0.587, 0.114)), dot(c, vec3(0.596, -0.274, -0.322)), dot(c, vec3(0.211, -0.523, 0.312))); }
vec3 rgb(vec3 c){ return vec3(c.x + 0.956 * c.y + 0.621 * c.z, c.x - 0.272 * c.y - 0.647 * c.z, c.x - 1.106 * c.y + 1.703 * c.z); }
void main(){
  vec2 uv = vUv; float lines = 270.0; float line = floor(uv.y * lines); int t = int(floor(uTime * 24.0));
  float jit = (h2(ivec2(int(line), t)) - 0.5) * 0.004 * uJitter * uAmount * (1.0 + uHigh);
  float band = smoothstep(0.03, 0.0, abs(fract(uv.y * 0.5 - uTime * 0.07) - 0.5) - 0.46) * uTracking * uAmount;
  uv.x += jit + band * 0.022 * sin(uv.y * 400.0 + uTime * 20.0);
  float px = 1.0 / uRes.x * (uRes.y / 1080.0);
  float y = 0.0; vec2 iq = vec2(0.0); float sp = 1.0 + 3.0 * uBleed;
  for (int i = -4; i <= 4; i++) { vec3 s = yiq(texture(uSrc, uv + vec2(float(i) * px * sp, 0.0)).rgb); iq += s.yz / 9.0; if (i == 0) y = s.x; }
  vec3 soft = texture(uSrc, uv + vec2(px * 1.5, 0.0)).rgb; y = mix(y, lum(soft), uSoftness * 0.5);
  y += (h2(ivec2(int(gl_FragCoord.x * 0.5), int(gl_FragCoord.y) + t * 7)) - 0.5) * 0.14 * uNoise * uAmount;
  y += band * 0.22;
  vec3 col = rgb(vec3(y, iq * (1.0 - 0.15 * uBleed)));
  col *= 0.9 + 0.1 * sin(uv.y * uRes.y * PI / max(1.0, uRes.y / 540.0));
  float hs = smoothstep(0.05, 0.0, uv.y); col = mix(col, vec3(h2(ivec2(int(gl_FragCoord.x), t)) * 0.8), hs * 0.75 * uHeadswitch * uAmount);
  col = saturate3(col, 0.86); col = col * 0.93 + 0.03;
  o = vec4(mix(texture(uSrc, vUv).rgb, col, uAmount), 1.0);
}`,
    }],
  }),
];
