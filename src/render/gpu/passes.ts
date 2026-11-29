// Fragment shaders for the compositor's own passes: media source, depth channel, transitions and the final output.

export const COPY_FRAGMENT = `uniform sampler2D uSrc; void main(){ o = texture(uSrc, vUv); }`;

export const SOLID_FRAGMENT = `void main(){ o = vec4(0.0, 0.0, 0.0, 1.0); }`;

/** Maps screen uv to image uv for a fitted, zoomed and offset picture. Shared by the colour and depth sources. */
const FIT = `uniform float uImgAspect; uniform float uFit; uniform float uUserScale; uniform vec2 uOffset;
vec2 fitScale(){
  float sa = asp(); float ia = uImgAspect;
  vec2 s = uFit < 0.5 ? (sa > ia ? vec2(1.0, ia / sa) : vec2(sa / ia, 1.0)) : (sa > ia ? vec2(sa / ia, 1.0) : vec2(1.0, ia / sa));
  return s / max(uUserScale, 0.05);
}
vec2 fitUv(vec2 uv){ vec2 s = fitScale(); vec2 c = 0.5 + (uOffset - 0.5) * max(1.0 - s, 0.0); return (uv - 0.5) * s + c; }
vec2 coverUv(vec2 uv){ float sa = asp(); float ia = uImgAspect; vec2 s = sa > ia ? vec2(1.0, ia / sa) : vec2(sa / ia, 1.0); return (uv - 0.5) * s + 0.5; }`;

/** Photo / video source with the clip's camera motion. Anything the picture does not cover shows a dimmed blur of it. */
export const MEDIA_FRAGMENT = `uniform sampler2D uPhoto; uniform float uRotation; ${FIT}
// Upright picture uv -> stored texture uv, for media shown turned clockwise by uRotation quarter turns.
vec2 stored(vec2 q){
  if (uRotation < 0.5) return q;
  if (uRotation < 1.5) return vec2(1.0 - q.y, q.x);
  if (uRotation < 2.5) return 1.0 - q;
  return vec2(q.y, 1.0 - q.x);
}
void main(){
  vec2 uv = camUv(vUv); vec2 q = fitUv(uv);
  vec3 col = texture(uPhoto, stored(q)).rgb;
  float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
  if (inside < 0.5) col = textureLod(uPhoto, stored(clamp(coverUv(uv), 0.0, 1.0)), 6.0).rgb * 0.45;
  o = vec4(col, 1.0);
}`;

/** Ground-plane depth estimate (near = 1): the bottom of the frame is closer, bright low-saturation sky is far. */
export const DEPTH_PRIOR_FRAGMENT = `uniform sampler2D uSrc;
void main(){
  vec3 c = texture(uSrc, vUv).rgb; float ground = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 0.85);
  float l = lum(c); float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float sky = smoothstep(0.55, 0.9, vUv.y) * smoothstep(0.35, 0.8, l - sat * 0.3);
  o = vec4(vec3(clamp(ground * 0.8 + 0.12 + (1.0 - l) * 0.08 - sky * 0.35, 0.0, 1.0)), 1.0);
}`;

/**
 * Final output: the finished frame, the lyric overlay (straight alpha) composited on top, and a static triangular
 * dither so dark gradients do not band once quantised to 8-bit video.
 */
export const OUTPUT_FRAGMENT = `uniform sampler2D uSrc; uniform sampler2D uOverlay; uniform float uHasOverlay; uniform float uDither;
void main(){
  vec3 c = max(texture(uSrc, vUv).rgb, 0.0);
  if (uHasOverlay > 0.5) { vec4 t = texture(uOverlay, vUv); c = mix(c, t.rgb, t.a); }
  ivec2 p = ivec2(gl_FragCoord.xy);
  float n = h2(p) + h2(p + ivec2(31, 17)) - 1.0;
  o = vec4(c + n * uDither / 255.0, 1.0);
}`;

/**
 * Export: packs the finished (float, undithered) frame into the exact bytes of a planar BT.709 limited-range
 * YUV 4:2:0 frame (yuv420p, or yuv420p10le when uTen = 1), top row first, so ffmpeg can encode it untouched.
 * Each output texel carries 4 consecutive bytes of that buffer. Chroma is left-sited (MPEG-2 / H.264 default) with a
 * [1 2 1] x [1 1] filter, and every sample gets static triangular dither of one code value before rounding.
 */
export const YUV_PACK_FRAGMENT = `uniform sampler2D uSrc; uniform int uW; uniform int uH; uniform int uTexW; uniform int uTen;
vec3 px(int x, int y){ return clamp(texelFetch(uSrc, ivec2(clamp(x, 0, uW - 1), uH - 1 - clamp(y, 0, uH - 1)), 0).rgb, 0.0, 1.0); }
const vec3 KY = vec3(0.2126, 0.7152, 0.0722);
float tpdf(int plane, int x, int y){ return h3(ivec3(x, y, plane)) + h3(ivec3(x + 7919, y + 104729, plane + 3)) - 1.0; }
int code(int s){
  float k = uTen == 1 ? 4.0 : 1.0; int top = uTen == 1 ? 1023 : 255;
  int wh = uW * uH; float v;
  if (s < wh) {
    int y = s / uW; int x = s - y * uW;
    v = (16.0 + 219.0 * dot(px(x, y), KY)) * k + tpdf(0, x, y);
  } else {
    s -= wh; int cw = uW / 2; int ch = uH / 2; int plane = 1;
    if (s >= cw * ch) { s -= cw * ch; plane = 2; }
    int cy = s / cw; int cx = s - cy * cw; int x = cx * 2; int y = cy * 2;
    vec3 c = (px(x - 1, y) + 2.0 * px(x, y) + px(x + 1, y) + px(x - 1, y + 1) + 2.0 * px(x, y + 1) + px(x + 1, y + 1)) * 0.125;
    float l = dot(c, KY);
    float d = plane == 1 ? (c.b - l) / 1.8556 : (c.r - l) / 1.5748;
    v = (128.0 + 224.0 * d) * k + tpdf(plane, cx, cy);
  }
  return clamp(int(floor(v + 0.5)), 0, top);
}
float byteAt(int n){
  if (uTen == 0) return float(code(n));
  int q = code(n / 2);
  return float((n & 1) == 0 ? (q & 255) : (q >> 8));
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); int base = 4 * (p.y * uTexW + p.x);
  o = vec4(byteAt(base), byteAt(base + 1), byteAt(base + 2), byteAt(base + 3)) / 255.0;
}`;

/** Index of each transition in TRANSITION_FRAGMENT. */
export const TRANSITION_INDEX = {
  crossfade: 0, blurDissolve: 1, dipBlack: 2, lightLeak: 3, zoom: 4, glitch: 5, dipWhite: 6,
  wipeLeft: 7, wipeRight: 8, wipeUp: 9, wipeDown: 10, slideLeft: 11, slideRight: 12, circle: 13,
} as const;

/** Clip-to-clip transitions. uMix runs 0 (all A, outgoing) to 1 (all B, incoming). */
export const TRANSITION_FRAGMENT = `uniform sampler2D uA; uniform sampler2D uB; uniform float uMix; uniform float uType;
vec3 blurred(sampler2D t, vec2 uv, float r){
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) { float k = sqrt((float(i) + 0.5) / 16.0); float a = float(i) * 2.399963; vec2 o2 = vec2(cos(a), sin(a)) * k * r * vec2(1.0 / asp(), 1.0); acc += texture(t, uv + o2).rgb; }
  return acc / 16.0;
}
vec3 A(vec2 uv){ return texture(uA, uv).rgb; }
vec3 B(vec2 uv){ return texture(uB, uv).rgb; }
float ease(float x){ return x * x * (3.0 - 2.0 * x); }
void main(){
  vec2 uv = vUv; int T = int(uType + 0.5); float m = clamp(uMix, 0.0, 1.0); float e = ease(m); vec3 col;
  const float SOFT = 0.015;
  if (T == 1) { col = mix(blurred(uA, uv, m * 0.03), blurred(uB, uv, (1.0 - m) * 0.03), e); }
  else if (T == 2) { col = m < 0.5 ? A(uv) * (1.0 - ease(m * 2.0)) : B(uv) * ease(m * 2.0 - 1.0); }
  else if (T == 3) {
    vec3 base = mix(A(uv), B(uv), e); float glow = sin(m * PI);
    vec3 leak = vec3(1.0, 0.62, 0.32) * smoothstep(1.2, 0.0, length((uv - vec2(0.15 + m * 0.7, 0.75)) * vec2(asp(), 1.0)));
    col = base + glow * (leak * 1.1 + vec3(0.18));
  }
  else if (T == 4) { vec2 ua = (uv - 0.5) / (1.0 + e * 0.25) + 0.5; vec2 ub = (uv - 0.5) / (0.8 + e * 0.2) + 0.5; col = mix(A(ua), B(clamp(ub, 0.0, 1.0)), e); }
  else if (T == 5) {
    float band = floor(uv.y * 44.0); float s1 = floor(m * 18.0);
    float s = (h2(ivec2(int(band), int(s1) + int(uSeed * 977.0))) - 0.5) * 0.09 * sin(m * PI);
    float on = step(0.55, h2(ivec2(int(band), int(s1) + 5)));
    vec2 gu = uv + vec2(s * on, 0.0); float sp = 0.006 * sin(m * PI) * on;
    vec3 a = vec3(texture(uA, gu + vec2(sp, 0.0)).r, texture(uA, gu).g, texture(uA, gu - vec2(sp, 0.0)).b);
    vec3 b = vec3(texture(uB, gu + vec2(sp, 0.0)).r, texture(uB, gu).g, texture(uB, gu - vec2(sp, 0.0)).b);
    col = mix(a, b, step(0.5, m));
  }
  else if (T == 6) { col = m < 0.5 ? mix(A(uv), vec3(1.0), ease(m * 2.0)) : mix(vec3(1.0), B(uv), ease(m * 2.0 - 1.0)); }
  else if (T >= 7 && T <= 10) {
    float edge = T == 7 ? 1.0 - uv.x : T == 8 ? uv.x : T == 9 ? uv.y : 1.0 - uv.y;
    float w = smoothstep(edge - SOFT, edge + SOFT, e * (1.0 + 2.0 * SOFT) - SOFT);
    col = mix(A(uv), B(uv), w);
  }
  else if (T == 11) { float x = uv.x + e; col = x < 1.0 ? A(vec2(x, uv.y)) : B(vec2(x - 1.0, uv.y)); }
  else if (T == 12) { float x = uv.x - e; col = x >= 0.0 ? A(vec2(x, uv.y)) : B(vec2(x + 1.0, uv.y)); }
  else if (T == 13) {
    float d = length((uv - 0.5) * vec2(asp(), 1.0)); float r = e * length(vec2(asp(), 1.0) * 0.5) * 1.02;
    col = mix(A(uv), B(uv), 1.0 - smoothstep(r - 0.01, r + 0.01, d));
  }
  else col = mix(A(uv), B(uv), e);
  o = vec4(max(col, 0.0), 1.0);
}`;
