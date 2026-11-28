// Shared GLSL for every effect and world. Original implementations of standard public techniques (hash-based value
// noise, fbm, dual-filter blur, golden-angle sampling, ...); nothing here is copied from a licensed shader.

export const VERTEX_SHADER = `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

/**
 * Frame uniforms every pass can read. uAspect is the aspect of the whole frame (targets may be smaller but never a
 * different shape). The audio bands are pre-scaled by the owning effect's React parameter and are zero for effects
 * that are not reactive, so a shader never hard-codes how strongly it listens.
 */
export const FRAGMENT_HEADER = `#version 300 es
precision highp float; precision highp int;
in vec2 vUv; out vec4 o;
uniform vec2 uRes; uniform float uTime; uniform float uAspect; uniform float uSeed;
uniform float uBass; uniform float uMid; uniform float uHigh; uniform float uRms; uniform float uBeat; uniform float uOnset;
uniform vec4 uCamera; uniform vec2 uParallax;
#define PI 3.14159265
#define TAU 6.2831853
float asp(){ return uAspect; }
uint pcg(uint v){ uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float h1(int a){ return float(pcg(uint(a))) * (1.0 / 4294967295.0); }
float h2(ivec2 c){ return float(pcg(pcg(uint(c.x)) + uint(c.y))) * (1.0 / 4294967295.0); }
float h3(ivec3 c){ return float(pcg(pcg(pcg(uint(c.x)) + uint(c.y)) + uint(c.z))) * (1.0 / 4294967295.0); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 hsv(float h, float s, float v){ vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
vec3 saturate3(vec3 c, float s){ return mix(vec3(lum(c)), c, s); }
vec2 mirrorUv(vec2 u){ return 1.0 - abs(1.0 - mod(u, 2.0)); }
// The scene camera as a uv transform: zoom, roll and pan, aspect-correct. Sources apply it; post effects never need to.
vec2 camUv(vec2 uv){
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  p = rot(-uCamera.y) * p; p /= max(uCamera.x, 0.01); p -= uCamera.zw;
  return p / vec2(uAspect, 1.0) + 0.5;
}
`;

/**
 * Value noise that is exactly periodic along z when per > 0 (the lattice index wraps), so animating z by `per` repeats
 * the picture bit for bit: seamless loops with no cross-fade. Octaves double both z-frequency and period.
 */
export const NOISE = `
float vn(vec3 p, int per){
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  int z0 = i.z; int z1 = i.z + 1;
  if (per > 0) { z0 = ((z0 % per) + per) % per; z1 = ((z1 % per) + per) % per; }
  float a = h3(ivec3(i.x, i.y, z0)), b = h3(ivec3(i.x + 1, i.y, z0)), c = h3(ivec3(i.x, i.y + 1, z0)), d = h3(ivec3(i.x + 1, i.y + 1, z0));
  float e = h3(ivec3(i.x, i.y, z1)), g = h3(ivec3(i.x + 1, i.y, z1)), hh = h3(ivec3(i.x, i.y + 1, z1)), k = h3(ivec3(i.x + 1, i.y + 1, z1));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(hh, k, f.x), f.y), f.z);
}
float fbm(vec2 p, float z, int per){
  float s = 0.0, a = 0.5; mat2 R = mat2(0.8, -0.6, 0.6, 0.8) * 2.03;
  for (int i = 0; i < 4; i++) { s += a * vn(vec3(p, z), per); p = R * p + vec2(17.1, 3.7); z *= 2.0; per = per > 0 ? per * 2 : 0; a *= 0.5; }
  return s / 0.9375;
}
// Per-seed lattice offset: shifts where in the noise field a scene samples, so one world yields endless variations.
vec2 seedOffset(){ return vec2(floor(uSeed * 977.0), floor(fract(uSeed * 31.7) * 977.0)) * 1.37; }
`;

