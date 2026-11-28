import { getEffect } from '../../effects/registry';
import { paramDeclarations, uniformName } from '../../effects/define';
import { defaultParams } from '../../effects/stack';
import type { EffectDef, EffectInstance, ParamDef, ParamValues, UniformValue } from '../../effects/types';
import type { AudioFeatureFrame } from '../../types';
import type { ClipTransform, TransitionType } from '../../project/types';
import { cameraFor } from '../camera';
import { GpuContext, type SamplerInput, type Target, type UniformInput } from './GpuContext';
import { DEPTH_PRIOR_FRAGMENT, MEDIA_FRAGMENT, OUTPUT_FRAGMENT, SOLID_FRAGMENT, TRANSITION_FRAGMENT, TRANSITION_INDEX } from './passes';

export type MediaElement = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap | VideoFrame;

export interface ClipRender {
  /** Source pixels (image, current video frame). Null draws black. */
  media: MediaElement | null;
  /** Changes whenever the media's pixels change (e.g. the video time), so the texture is re-uploaded. */
  mediaStamp: number;
  transform: ClipTransform;
  effects: EffectInstance[];
  /** Seconds since the clip started, and its length (for camera motion). */
  clipTime: number;
  clipDuration: number;
  audio: AudioFeatureFrame;
  seed: number;
}

interface Slot { a: Target; b: Target; result: Target }

interface MediaTexture { tex: WebGLTexture; width: number; height: number; stamp: number }

const HEX_CACHE = new Map<string, number[]>();
function hexToVec3(hex: string): number[] {
  let value = HEX_CACHE.get(hex);
  if (!value) {
    const raw = hex.replace('#', '');
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw.padEnd(6, '0').slice(0, 6);
    const n = Number.parseInt(full, 16);
    value = Number.isFinite(n) ? [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] : [1, 1, 1];
    HEX_CACHE.set(hex, value);
  }
  return value;
}

/** Schema parameter values as GLSL uniforms (colour -> vec3, select -> option index, bool -> 0/1). */
export function paramUniforms(params: ParamDef[], values: ParamValues): Record<string, number | number[]> {
  const out: Record<string, number | number[]> = {};
  for (const param of params) {
    const value = values[param.key] ?? param.default;
    let uniform: number | number[];
    if (param.type === 'color') uniform = hexToVec3(String(value));
    else if (param.type === 'select') uniform = Math.max(0, param.options.findIndex((option) => option.value === value));
    else if (param.type === 'bool') uniform = value ? 1 : 0;
    else uniform = Number(value);
    out[uniformName(param.key)] = uniform;
  }
  return out;
}

function mediaSize(media: MediaElement) {
  if (media instanceof HTMLVideoElement) return { width: media.videoWidth, height: media.videoHeight };
  if (media instanceof HTMLImageElement) return { width: media.naturalWidth || media.width, height: media.naturalHeight || media.height };
  if (typeof VideoFrame !== 'undefined' && media instanceof VideoFrame) return { width: media.displayWidth, height: media.displayHeight };
  return { width: (media as ImageBitmap).width, height: (media as ImageBitmap).height };
}

/**
 * The GPU compositor: media -> ordered effect stack per clip, two clips blended by a transition, lyric overlay on top.
 * A frame is a pure function of its inputs (nothing carries over between frames except texture caches), so preview
 * and export render identical frames.
 */
export class GpuPipeline {
  readonly canvas: HTMLCanvasElement;
  readonly gpu: GpuContext;
  private widthValue = 0;
  private heightValue = 0;
  private slots: [Slot, Slot] | null = null;
  private mixTarget: Target | null = null;
  private depth: Target | null = null;
  private neutralDepth: WebGLTexture;
  private whiteMask: WebGLTexture;
  private overlayTex: WebGLTexture | null = null;
  private mediaTextures = new WeakMap<object, MediaTexture>();
  private failed = new Set<string>();
  readonly errors = new Map<string, string>();

  private constructor(canvas: HTMLCanvasElement, gpu: GpuContext) {
    this.canvas = canvas;
    this.gpu = gpu;
    this.neutralDepth = gpu.solidTexture(128, 128, 128);
    this.whiteMask = gpu.solidTexture(255, 255, 255);
  }

  static create(canvas: HTMLCanvasElement = document.createElement('canvas')): GpuPipeline | null {
    const gpu = GpuContext.create(canvas);
    return gpu ? new GpuPipeline(canvas, gpu) : null;
  }

  get width() { return this.widthValue; }
  get height() { return this.heightValue; }
  get lost() { return this.gpu.lost; }

  resize(width: number, height: number) {
    width = Math.max(2, Math.round(width));
    height = Math.max(2, Math.round(height));
    if (width === this.widthValue && height === this.heightValue && this.slots) return;
    const { gpu } = this;
    if (this.slots) for (const slot of this.slots) { gpu.release(slot.a); gpu.release(slot.b); }
    if (this.mixTarget) gpu.release(this.mixTarget);
    if (this.depth) gpu.release(this.depth);
    this.widthValue = width;
    this.heightValue = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.slots = [0, 1].map(() => {
      const a = gpu.acquire(width, height, 'half');
      const b = gpu.acquire(width, height, 'half');
      return { a, b, result: a };
    }) as [Slot, Slot];
    this.mixTarget = gpu.acquire(width, height, 'half');
    this.depth = gpu.acquire(width, height, 'byte');
  }

  private program(key: string, fragment: string, declarations = '') {
    if (this.failed.has(key)) return null;
    try {
      return this.gpu.program(fragment, declarations);
    } catch (error) {
      this.failed.add(key);
      this.errors.set(key, String((error as Error).message ?? error));
      console.warn(`[gpu] ${key} failed to compile and is skipped`, error);
      return null;
    }
  }

  private frameUniforms(input: ClipRender, reactScale: number): Record<string, UniformInput> {
    const { audio } = input;
    const aspect = this.widthValue / this.heightValue;
    const camera = cameraFor(input.transform, input.clipTime, input.clipDuration, aspect);
    return {
      uTime: input.clipTime,
      uAspect: aspect,
      uSeed: ((input.seed >>> 0) % 100000) / 100000,
      uBass: audio.bass * reactScale, uMid: audio.mid * reactScale, uHigh: audio.high * reactScale,
      uRms: audio.rms * reactScale, uBeat: audio.beatPulse * reactScale, uOnset: audio.onset * reactScale,
      uCamera: [camera.zoom, camera.roll, camera.panX, camera.panY],
      uParallax: [0, 0],
    };
  }

  /** Uploads (or refreshes) the texture for a source. Very large photos are downscaled once on the way in. */
  private mediaTexture(media: MediaElement, stamp: number): MediaTexture | null {
    const { width, height } = mediaSize(media);
    if (!width || !height) return null;
    const existing = this.mediaTextures.get(media);
    if (existing && existing.stamp === stamp && existing.width === width && existing.height === height) return existing;
    const limit = Math.min(this.gpu.maxTextureSize, 8192);
    let source: TexImageSource = media;
    if (Math.max(width, height) > limit) {
      const k = limit / Math.max(width, height);
      const scaled = document.createElement('canvas');
      scaled.width = Math.round(width * k);
      scaled.height = Math.round(height * k);
      scaled.getContext('2d')!.drawImage(media as CanvasImageSource, 0, 0, scaled.width, scaled.height);
      source = scaled;
    }
    const tex = this.gpu.uploadTexture(source, existing?.tex, true);
    const entry: MediaTexture = { tex, width, height, stamp };
    this.mediaTextures.set(media, entry);
    return entry;
  }

  private drawSource(target: Target, input: ClipRender) {
    const { gpu } = this;
    const texture = input.media ? this.mediaTexture(input.media, input.mediaStamp) : null;
    const program = texture ? this.program('media', MEDIA_FRAGMENT) : null;
    if (!texture || !program) {
      gpu.draw(this.program('solid', SOLID_FRAGMENT)!, target, {}, {});
      return;
    }
    const t = input.transform;
    gpu.draw(program, target, { uPhoto: texture.tex }, {
      ...this.frameUniforms(input, 0), uRes: [target.w, target.h], uImgAspect: texture.width / texture.height,
      uFit: t.fit === 'contain' ? 1 : 0, uUserScale: t.scale, uOffset: [t.offsetX, t.offsetY],
    });
  }

  private runEffect(def: EffectDef, instance: EffectInstance, io: { cur: Target; other: Target }, input: ClipRender) {
    const { gpu } = this;
    const reactScale = def.reactive ? Number(instance.params.react ?? 0.5) * 2 : 0;
    const common = this.frameUniforms(input, reactScale);
    const params = paramUniforms(def.params, instance.params);
    const declarations = paramDeclarations(def.params);
    const temps = new Map<string, Target>();
    const time = Number(common.uTime);
    try {
      for (let index = 0; index < def.passes.length; index++) {
        const pass = def.passes[index];
        const last = index === def.passes.length - 1;
        const program = this.program(`fx:${def.id}:${pass.id}`, pass.frag, declarations);
        if (!program) return;
        let out: Target;
        if (last) out = io.other;
        else {
          const w = pass.size ? pass.size[0] : this.widthValue * (pass.scale ?? 1);
          const h = pass.size ? pass.size[1] : this.heightValue * (pass.scale ?? 1);
          out = gpu.acquire(w, h, pass.format ?? 'half', !!pass.mips);
          temps.set(pass.id, out);
        }
        const samplers: Record<string, SamplerInput> = {};
        for (const [name, ref] of Object.entries(pass.inputs ?? { uSrc: 'input' })) {
          samplers[name] = ref === 'input' ? io.cur
            : ref === 'depth' ? (this.depth ?? this.neutralDepth)
              : ref === 'mask' ? this.whiteMask
                : (temps.get(ref) ?? io.cur);
        }
        const extra: Record<string, UniformValue> = pass.uniforms?.({ params: instance.params, time, width: out.w, height: out.h }) ?? {};
        gpu.draw(program, out, samplers, { ...common, ...params, ...extra, uRes: [out.w, out.h] });
        if (pass.mips) gpu.generateMips(out);
      }
    } finally {
      for (const target of temps.values()) gpu.release(target);
    }
    [io.cur, io.other] = [io.other, io.cur];
  }

  /** Renders one clip (media + effect stack) into slot 0 or 1. */
  renderClip(slotIndex: 0 | 1, input: ClipRender) {
    if (!this.slots) throw new Error('GpuPipeline.resize() must be called first');
    const slot = this.slots[slotIndex];
    const io = { cur: slot.a, other: slot.b };
    this.drawSource(io.cur, input);
    const stack = input.effects.filter((effect) => effect.enabled && Number(effect.params.amount ?? 1) > 0);
    if (stack.some((effect) => getEffect(effect.type)?.needsDepth) && this.depth) {
      const program = this.program('depth-prior', DEPTH_PRIOR_FRAGMENT);
      if (program) this.gpu.draw(program, this.depth, { uSrc: io.cur }, { ...this.frameUniforms(input, 0), uRes: [this.depth.w, this.depth.h] });
    }
    for (const instance of stack) {
      const def = getEffect(instance.type);
      if (def) this.runEffect(def, { ...instance, params: { ...defaultParams(def.params), ...instance.params } }, io, input);
    }
    slot.result = io.cur;
  }

  /** Blends slot 0 (outgoing) into slot 1 (incoming). `mix` is 0..1. Call `output` afterwards. */
  transition(type: TransitionType, mix: number, seed: number) {
    if (!this.slots || !this.mixTarget) return;
    const program = this.program('transition', TRANSITION_FRAGMENT);
    if (!program) return;
    this.gpu.draw(program, this.mixTarget, { uA: this.slots[0].result, uB: this.slots[1].result }, {
      uRes: [this.widthValue, this.heightValue], uAspect: this.widthValue / this.heightValue, uMix: mix,
      uType: TRANSITION_INDEX[type] ?? 0, uSeed: ((seed >>> 0) % 100000) / 100000,
    });
  }

  /**
   * Draws the finished frame to the canvas: the transition result when `fromTransition`, else slot 0, else black.
   * `overlay` (e.g. the lyric canvas) is composited on top.
   */
  output(source: 'slot0' | 'transition' | 'black', overlay?: TexImageSource | null) {
    if (!this.slots || !this.mixTarget) return;
    const program = this.program('output', OUTPUT_FRAGMENT);
    if (!program) return;
    if (source === 'black') this.gpu.draw(this.program('solid', SOLID_FRAGMENT)!, this.slots[0].a, {}, {});
    const src = source === 'transition' ? this.mixTarget : source === 'black' ? this.slots[0].a : this.slots[0].result;
    if (overlay) this.overlayTex = this.gpu.uploadTexture(overlay, this.overlayTex ?? undefined, false);
    this.gpu.draw(program, null, { uSrc: src, uOverlay: overlay && this.overlayTex ? this.overlayTex : this.whiteMask }, {
      uRes: [this.widthValue, this.heightValue], uHasOverlay: overlay ? 1 : 0,
    });
  }

  /** Reads the canvas just drawn by `output` as RGBA bytes (rows bottom-up). Call in the same task as `output`. */
  readFrame(into?: Uint8Array): Uint8Array {
    const { gl } = this.gpu;
    const out = into && into.length === this.widthValue * this.heightValue * 4 ? into : new Uint8Array(this.widthValue * this.heightValue * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, this.widthValue, this.heightValue, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }

  dispose() {
    this.gpu.dispose();
  }
}
