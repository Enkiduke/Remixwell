import { color, defineEffect, num } from '../define';
import type { EffectDef } from '../types';

/**
 * Depth-aware effects read the G-buffer depth channel (near = 1, far = 0). Until a real depth map is available (the
 * monocular depth model arrives with the next phase) the pipeline fills the channel with a ground-plane estimate, so
 * these effects already work on any picture and simply get better when a measured map replaces it.
 */
export const DEPTH_EFFECTS: EffectDef[] = [
  defineEffect({
    id: 'parallax', label: '2.5D Parallax', category: 'Depth', cost: 3, needsDepth: true,
    description: 'Orbits the camera around a still picture: near things slide further than far things.',
    reactive: true,
    params: [
      num('orbit', 'Orbit', 0.6, 0, 1.5),
      num('speed', 'Speed', 0.5, 0, 2),
      num('focus', 'Focus plane', 0.45, 0, 1, 0.01, { help: 'The depth that stays still; nearer slides one way, farther the other.' }),
      num('edgeFix', 'Edge cleanup', 0.8, 0, 1, 0.01, { help: 'Sharpens depth silhouettes and fills exposed background from nearby pixels.' }),
    ],
    passes: [
      { id: 'copy', mips: true, frag: 'uniform sampler2D uSrc; void main(){ o = texture(uSrc, vUv); }' },
      {
        // Restore discontinuities softened by depth estimation; a depth ramp at a silhouette becomes a stretched wall.
        id: 'dfix', inputs: { uDepth: 'depth' },
        frag: `uniform sampler2D uDepth;
void main(){
  float base = texture(uDepth, vUv).r, low = base, high = base;
  vec2 px = 2.0 / uRes;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { float d = texture(uDepth, vUv + vec2(x, y) * px).r; low = min(low, d); high = max(high, d); }
  float sharp = base < (low + high) * 0.5 ? low : high;
  o = vec4(mix(base, sharp, step(0.12, high - low) * uEdgeFix), base, 0.0, 1.0);
}`,
      },
      {
        id: 'parallax', inputs: { uSrc: 'copy', uDfix: 'dfix' },
        uniforms: ({ params, time }) => {
          const a = time * Number(params.speed) * 0.7; const s = 0.05 * Number(params.orbit);
          return { uCamOff: [Math.cos(a) * s, Math.sin(a) * s * 0.44] };
        },
        frag: `uniform sampler2D uSrc; uniform sampler2D uDfix; uniform vec2 uCamOff;
float depthAt(vec2 uv){ ivec2 sz = textureSize(uDfix, 0); return texelFetch(uDfix, clamp(ivec2(uv * vec2(sz)), ivec2(0), sz - 1), 0).r; }
vec3 rawRelief(vec2 uv, vec2 cam){
  float lo = 0.0, hi = 1.0;
  for (int i = 0; i <= 32; i++) { float t = 1.0 - float(i) / 32.0; if (texture(uDfix, uv + (t - uFocus) * cam).g >= t) { lo = t; hi = t + 1.0 / 32.0; break; } }
  for (int i = 0; i < 7; i++) { float m = (lo + hi) * 0.5; if (texture(uDfix, uv + (m - uFocus) * cam).g >= m) lo = m; else hi = m; }
  return vec3(uv + (lo - uFocus) * cam, lo);
}
vec3 relief(vec2 uv, vec2 cam){
  for (int i = 0; i <= 48; i++) {
    float t = 1.0 - float(i) / 48.0; vec2 q = uv + (t - uFocus) * cam;
    float d = depthAt(q); vec2 hit = uv + (d - uFocus) * cam;
    if (d >= t && abs(depthAt(hit) - d) < 0.012) return vec3(hit, d);
  }
  return vec3(uv - uFocus * cam, -1.0);
}
void main(){
  vec2 cam = (uCamOff + uParallax) * (1.0 + uBeat * 0.4);
  vec3 r = uEdgeFix < 0.001 ? rawRelief(vUv, cam * uAmount) : relief(vUv, cam * uAmount); vec2 q = r.xy;
  vec3 sharp = texture(uSrc, q).rgb;
  float target = r.z; float raw = texture(uDfix, q).g;
  bool hole = target < 0.0;
  if (hole) {
    target = depthAt(q);
    for (int i = 1; i <= 12; i++) for (int side = -1; side <= 1; side += 2) target = min(target, depthAt(q + normalize(cam + vec2(0.00001)) * float(side * i) * 0.006));
  }
  float mismatch = hole || abs(raw - target) > 0.025 ? 1.0 : 0.0;
  vec2 best = q; float bestScore = 1e5;
  if (mismatch > 0.0) for (int i = 1; i <= 14; i++) for (int side = -1; side <= 1; side += 2) {
    vec2 candidate = q + normalize(cam + vec2(0.00001)) * float(side * i) * 0.004;
    float d = texture(uDfix, candidate).g;
    float score = abs(d - target) * 20.0 + float(i) * 0.002;
    if (score < bestScore) { best = candidate; bestScore = score; }
  }
  vec3 filled = textureLod(uSrc, best, 1.0).rgb;
  o = vec4(mix(sharp, filled, mismatch * uEdgeFix * uAmount), 1.0);
}`,
      },
    ],
  }),

  defineEffect({
    id: 'dof', label: 'Depth of Field', category: 'Depth', cost: 3, needsDepth: true,
    description: 'Out-of-focus areas melt into bokeh; the focus plane can rack back and forth with the music.',
    reactive: true,
    params: [
      num('focus', 'Focus plane', 0.55, 0, 1),
      num('blur', 'Blur amount', 0.9, 0, 2),
      num('rack', 'Rack focus', 0.4, 0, 1, 0.01, { help: 'How far the focus plane drifts back and forth.' }),
      num('speed', 'Rack speed', 0.5, 0, 2),
      num('highlights', 'Bokeh highlights', 0.6, 0, 1),
    ],
    passes: [{
      id: 'dof', inputs: { uSrc: 'input', uDepthS: 'depth' },
      frag: `uniform sampler2D uSrc; uniform sampler2D uDepthS;
void main(){
  float focus = clamp(uFocus + sin(uTime * uSpeed) * 0.3 * uRack + uBeat * 0.05, 0.0, 1.0);
  float d = texture(uDepthS, vUv).r; float coc = abs(d - focus) * 0.045 * uBlur * uAmount;
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int i = 0; i < 28; i++) {
    float r = sqrt((float(i) + 0.5) / 28.0); float a = float(i) * 2.399963; vec2 off = vec2(cos(a), sin(a)) * r * coc * vec2(1.0 / asp(), 1.0);
    vec3 s = texture(uSrc, vUv + off).rgb; float sd = texture(uDepthS, vUv + off).r;
    float w = (1.0 + pow(lum(s), 3.0) * 6.0 * uHighlights) * (abs(sd - focus) * 0.045 * uBlur * uAmount + 0.0015 > r * coc * 0.5 ? 1.0 : 0.15);
    acc += s * w; ws += w;
  }
  o = vec4(acc / ws, 1.0);
}`,
    }],
  }),

  defineEffect({
    id: 'depthFog', label: 'Depth Fog', category: 'Depth', cost: 1, needsDepth: true,
    description: 'Atmospheric perspective: distant things fade into a coloured haze.',
    reactive: true,
    params: [
      num('density', 'Density', 0.7, 0, 1.5),
      num('falloff', 'Falloff', 1.4, 0.4, 3),
      color('colorA', 'Haze (low)', '#9a7ab0'),
      color('colorB', 'Haze (high)', '#ffc08a'),
    ],
    passes: [{
      id: 'fog', inputs: { uSrc: 'input', uDepthS: 'depth' },
      frag: `uniform sampler2D uSrc; uniform sampler2D uDepthS;
void main(){
  float d = texture(uDepthS, vUv).r; vec3 c = texture(uSrc, vUv).rgb; float f = pow(1.0 - d, uFalloff) * 0.6 * uDensity * uAmount * (1.0 + uBass * 0.15);
  vec3 fogc = mix(uColorA, uColorB, smoothstep(0.2, 0.8, vUv.y));
  o = vec4(mix(c, fogc, clamp(f, 0.0, 0.95)), 1.0);
}`,
    }],
  }),
];
