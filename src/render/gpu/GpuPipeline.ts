import { getEffect } from '../../effects/registry';
import { paramDeclarations, uniformName } from '../../effects/define';
import { defaultParams } from '../../effects/stack';
import type { EffectDef, EffectInstance, ParamDef, ParamValues, UniformValue } from '../../effects/types';
import type { AudioFeatureFrame } from '../../types';
import type { ClipTransform, TransitionType } from '../../project/types';
import { cameraFor } from '../camera';
import { GpuContext, type SamplerInput, type Target, type UniformInput } from './GpuContext';
import { DEPTH_PRIOR_FRAGMENT, MEDIA_FRAGMENT, OUTPUT_FRAGMENT, SOLID_FRAGMENT, TRANSITION_FRAGMENT, TRANSITION_INDEX, YUV_PACK_FRAGMENT } from './passes';

export type MediaElement = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap | VideoFrame;

export interface ClipRender {
  /**
   * Source pixels (image, current video frame). Null draws the last texture uploaded under `mediaKey` if there is
   * one (a <video> that is seeking or still loading keeps its last frame instead of flashing black), else black.
   */
  media: MediaElement | null;
  /** Changes whenever the media's pixels change (e.g. the video time), so the texture is re-uploaded. */
  mediaStamp: number;
  /** Identity of the texture to reuse when `media` is a new object every frame (decoded VideoFrames). */
  mediaKey?: object;
  /**
   * Clockwise quarter turns to show the media upright (a phone clip's track matrix). Only for decoded VideoFrames,
   * which arrive as stored; <video> and images are already upright.
   */
  mediaRotation?: 0 | 1 | 2 | 3;
  transform: ClipTransform;
  effects: EffectInstance[];
  /** Seconds since the clip started, and its length (for camera motion). */
  clipTime: number;
  clipDuration: number;
  audio: AudioFeatureFrame;
  seed: number;
}

export interface GlobalEffectsRender {
  effects: EffectInstance[];
  time: number;
  audio: AudioFeatureFrame;
  seed: number;
}

interface EffectFrameContext {
  time: number;
  audio: AudioFeatureFrame;
  seed: number;
  transform?: ClipTransform;
  clipDuration?: number;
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
export interface PendingRead { buffer: WebGLBuffer; bytes: number; sync: WebGLSync }

export class GpuPipeline {
  readonly canvas: HTMLCanvasElement;
  readonly gpu: GpuContext;
  private widthValue = 0;
  private heightValue = 0;
  private slots: [Slot, Slot] | null = null;
  private mixTarget: Target | null = null;
  private mixResult: Target | null = null;
  private depth: Target | null = null;
  private neutralDepth: WebGLTexture;
  private whiteMask: WebGLTexture;
  private overlayTex: WebGLTexture | null = null;
  private final: Target | null = null;
  private packed: Target | null = null;
  private freeBuffers: Array<{ buffer: WebGLBuffer; bytes: number }> = [];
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
    this.mixResult = null;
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

  private frameUniforms(input: EffectFrameContext, reactScale: number): Record<string, UniformInput> {
    const { audio } = input;
    const aspect = this.widthValue / this.heightValue;
    const camera = input.transform
      ? cameraFor(input.transform, input.time, input.clipDuration ?? 0, aspect)
      : { zoom: 1, roll: 0, panX: 0, panY: 0 };
    return {
      uTime: input.time,
      uAspect: aspect,
      uSeed: ((input.seed >>> 0) % 100000) / 100000,
      uBass: audio.bass * reactScale, uMid: audio.mid * reactScale, uHigh: audio.high * reactScale,
      uRms: audio.rms * reactScale, uBeat: audio.beatPulse * reactScale, uOnset: audio.onset * reactScale,
      uCamera: [camera.zoom, camera.roll, camera.panX, camera.panY],
      uParallax: [0, 0],
    };
  }

  /** Uploads (or refreshes) the texture for a source. Very large photos are downscaled once on the way in. */
  private mediaTexture(media: MediaElement, stamp: number, key: object = media): MediaTexture | null {
    const { width, height } = mediaSize(media);
    if (!width || !height) return null;
    const existing = this.mediaTextures.get(key);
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
    this.mediaTextures.set(key, entry);
    return entry;
  }

  private drawSource(target: Target, input: ClipRender) {
    const { gpu } = this;
    const texture = input.media ? this.mediaTexture(input.media, input.mediaStamp, input.mediaKey)
      : input.mediaKey ? this.mediaTextures.get(input.mediaKey) ?? null : null;
    const program = texture ? this.program('media', MEDIA_FRAGMENT) : null;
    if (!texture || !program) {
      gpu.draw(this.program('solid', SOLID_FRAGMENT)!, target, {}, {});
      return;
    }
    const t = input.transform;
    const turns = input.mediaRotation ?? 0;
    const ctx: EffectFrameContext = {
      time: input.clipTime,
      audio: input.audio,
      seed: input.seed,
      transform: input.transform,
      clipDuration: input.clipDuration,
    };
    gpu.draw(program, target, { uPhoto: texture.tex }, {
      ...this.frameUniforms(ctx, 0), uRes: [target.w, target.h], uRotation: turns,
      uImgAspect: turns % 2 ? texture.height / texture.width : texture.width / texture.height,
      uFit: t.fit === 'contain' ? 1 : 0, uUserScale: t.scale, uOffset: [t.offsetX, t.offsetY],
    });
  }

  private runEffect(def: EffectDef, instance: EffectInstance, io: { cur: Target; other: Target }, ctx: EffectFrameContext) {
    const { gpu } = this;
    const reactScale = def.reactive ? Number(instance.params.react ?? 0.5) * 2 : 0;
    const common = this.frameUniforms(ctx, reactScale);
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

  private activeEffects(effects: EffectInstance[]): EffectInstance[] {
    return effects.filter((effect) => effect.enabled && Number(effect.params.amount ?? 1) > 0);
  }

  private runEffectStack(effects: EffectInstance[], io: { cur: Target; other: Target }, ctx: EffectFrameContext) {
    const stack = this.activeEffects(effects);
    if (stack.length === 0) return;
    if (stack.some((effect) => getEffect(effect.type)?.needsDepth) && this.depth) {
      const program = this.program('depth-prior', DEPTH_PRIOR_FRAGMENT);
      if (program) this.gpu.draw(program, this.depth, { uSrc: io.cur }, { ...this.frameUniforms(ctx, 0), uRes: [this.depth.w, this.depth.h] });
    }
    for (const instance of stack) {
      const def = getEffect(instance.type);
      if (def) this.runEffect(def, { ...instance, params: { ...defaultParams(def.params), ...instance.params } }, io, ctx);
    }
  }

  /** Renders one clip (media + effect stack) into slot 0 or 1. */
  renderClip(slotIndex: 0 | 1, input: ClipRender) {
    if (!this.slots) throw new Error('GpuPipeline.resize() must be called first');
    const slot = this.slots[slotIndex];
    const io = { cur: slot.a, other: slot.b };
    this.drawSource(io.cur, input);
    this.runEffectStack(input.effects, io, {
      time: input.clipTime,
      audio: input.audio,
      seed: input.seed,
      transform: input.transform,
      clipDuration: input.clipDuration,
    });
    slot.result = io.cur;
  }

  /** Applies the project-wide effects layer onto a rendered clip slot or transition mix target. */
  applyEffects(target: 0 | 1 | 'transition', input: GlobalEffectsRender) {
    if (!this.slots || !this.mixTarget) return;
    if (this.activeEffects(input.effects).length === 0) return;
    const ctx: EffectFrameContext = { time: input.time, audio: input.audio, seed: input.seed };
    if (target === 'transition') {
      const cur = this.mixResult ?? this.mixTarget;
      const io = { cur, other: this.slots[0].a };
      this.runEffectStack(input.effects, io, ctx);
      this.mixResult = io.cur;
      return;
    }
    const slot = this.slots[target];
    const io = { cur: slot.result, other: slot.result === slot.a ? slot.b : slot.a };
    this.runEffectStack(input.effects, io, ctx);
    slot.result = io.cur;
  }

  /** Fills a slot with black (the other side of a start or end transition). */
  renderBlack(slotIndex: 0 | 1) {
    if (!this.slots) return;
    const slot = this.slots[slotIndex];
    this.gpu.draw(this.program('solid', SOLID_FRAGMENT)!, slot.a, {}, {});
    slot.result = slot.a;
  }

  /** Uploads a media frame ahead of time (the preview parks the next clip's video on its first frame). */
  warm(media: MediaElement, stamp: number) {
    this.mediaTexture(media, stamp);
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
    this.mixResult = this.mixTarget;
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
    const src = source === 'transition' ? (this.mixResult ?? this.mixTarget) : source === 'black' ? this.slots[0].a : this.slots[0].result;
    if (overlay) this.overlayTex = this.gpu.uploadTexture(overlay, this.overlayTex ?? undefined, false);
    this.gpu.draw(program, null, { uSrc: src, uOverlay: overlay && this.overlayTex ? this.overlayTex : this.whiteMask }, {
      uRes: [this.widthValue, this.heightValue], uHasOverlay: overlay ? 1 : 0, uDither: 1,
    });
  }

  /** Bytes in one packed frame for `encode` at this size. */
  frameBytes(bits: 8 | 10) {
    return (this.widthValue * this.heightValue * 3) / 2 * (bits === 10 ? 2 : 1);
  }

  /**
   * Export path: composites like `output` but at full float precision into an offscreen target, then packs it on
   * the GPU into a ready-to-encode YUV 4:2:0 frame (see YUV_PACK_FRAGMENT). Follow with `beginRead`.
   */
  encode(source: 'slot0' | 'transition' | 'black', overlay: TexImageSource | null, bits: 8 | 10) {
    if (!this.slots || !this.mixTarget) return;
    const { gpu } = this;
    const output = this.program('output', OUTPUT_FRAGMENT);
    const pack = this.program('yuv-pack', YUV_PACK_FRAGMENT);
    if (!output || !pack) throw new Error('The export shaders failed to compile.');
    const w = this.widthValue;
    const h = this.heightValue;
    if (source === 'black') gpu.draw(this.program('solid', SOLID_FRAGMENT)!, this.slots[0].a, {}, {});
    const src = source === 'transition' ? (this.mixResult ?? this.mixTarget) : source === 'black' ? this.slots[0].a : this.slots[0].result;
    if (overlay) this.overlayTex = gpu.uploadTexture(overlay, this.overlayTex ?? undefined, false);
    if (this.final?.w !== w || this.final?.h !== h) {
      if (this.final) gpu.release(this.final);
      this.final = gpu.acquire(w, h, 'half');
    }
    gpu.draw(output, this.final, { uSrc: src, uOverlay: overlay && this.overlayTex ? this.overlayTex : this.whiteMask }, {
      uRes: [w, h], uHasOverlay: overlay ? 1 : 0, uDither: 0,
    });
    const texW = w;
    const texH = Math.ceil(this.frameBytes(bits) / 4 / texW);
    if (this.packed?.w !== texW || this.packed?.h !== texH) {
      if (this.packed) gpu.release(this.packed);
      this.packed = gpu.acquire(texW, texH, 'byte');
    }
    gpu.draw(pack, this.packed, { uSrc: this.final }, {
      uRes: [texW, texH], uW: { i: w }, uH: { i: h }, uTexW: { i: texW }, uTen: { i: bits === 10 ? 1 : 0 },
    });
  }

  /** Starts an asynchronous read of the frame `encode` just packed, into a pixel buffer; nothing waits for the GPU. */
  beginRead(): PendingRead {
    const { gl } = this.gpu;
    const target = this.packed;
    if (!target) throw new Error('encode() must be called before beginRead()');
    const bytes = target.w * target.h * 4;
    let buffer = this.freeBuffers.pop();
    if (!buffer || buffer.bytes !== bytes) {
      if (buffer) gl.deleteBuffer(buffer.buffer);
      buffer = { buffer: gl.createBuffer()!, bytes };
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer.buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer.buffer);
    gl.readPixels(0, 0, target.w, target.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    gl.flush();
    return { ...buffer, sync };
  }

  /** Waits (without blocking the thread) for a read to land, then copies its first `into.length` bytes out. */
  async finishRead(read: PendingRead, into: Uint8Array) {
    const { gl } = this.gpu;
    while (gl.clientWaitSync(read.sync, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((r) => setTimeout(r, 1));
    gl.deleteSync(read.sync);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, read.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, into, 0, Math.min(into.length, read.bytes));
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.freeBuffers.push({ buffer: read.buffer, bytes: read.bytes });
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
    for (const { buffer } of this.freeBuffers) this.gpu.gl.deleteBuffer(buffer);
    this.freeBuffers = [];
    this.gpu.dispose();
  }
}
