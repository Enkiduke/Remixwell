import { FRAGMENT_HEADER, VERTEX_SHADER } from '../../effects/shaders/common';

export interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  mips: boolean;
  format: 'half' | 'byte';
}

export type UniformInput = number | number[] | { i: number };
export type SamplerInput = Target | WebGLTexture;

interface Program {
  program: WebGLProgram;
  locations: Map<string, WebGLUniformLocation | null>;
}

/**
 * Thin WebGL2 wrapper: programs compiled once and cached by source, render targets pooled by size/format, and one
 * full-screen-triangle draw call. Nothing here knows about effects or scenes.
 */
export class GpuContext {
  readonly gl: WebGL2RenderingContext;
  /** True when half-float render targets are available (otherwise targets are 8-bit and bright values clip). */
  readonly halfFloat: boolean;
  readonly maxTextureSize: number;
  private programs = new Map<string, Program>();
  private pool = new Map<string, Target[]>();
  private live = new Set<Target>();
  lost = false;

  readonly canvas: HTMLCanvasElement | OffscreenCanvas;

  private constructor(canvas: HTMLCanvasElement | OffscreenCanvas, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.halfFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    canvas.addEventListener?.('webglcontextlost', (event) => { event.preventDefault(); this.lost = true; });
  }

  static create(canvas: HTMLCanvasElement | OffscreenCanvas): GpuContext | null {
    try {
      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
      return gl ? new GpuContext(canvas, gl) : null;
    } catch {
      return null;
    }
  }

  /** Compiles (once) and returns the program for `fragment`. `declarations` are uniform/sampler lines for the shader. */
  program(fragment: string, declarations = ''): Program {
    const key = `${declarations}\u0000${fragment}`;
    const cached = this.programs.get(key);
    if (cached) return cached;
    const { gl } = this;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader) ?? '';
        const numbered = source.split('\n').map((line, index) => `${index + 1}: ${line}`).join('\n');
        gl.deleteShader(shader);
        throw new Error(`Shader compile failed: ${log}\n${numbered.slice(0, 4000)}`);
      }
      return shader;
    };
    const vertex = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compile(gl.FRAGMENT_SHADER, `${FRAGMENT_HEADER}\n${declarations}\n${fragment}`);
    const program = gl.createProgram()!;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? '';
      gl.deleteProgram(program);
      throw new Error(`Shader link failed: ${log}`);
    }
    const record: Program = { program, locations: new Map() };
    this.programs.set(key, record);
    return record;
  }

  private location(program: Program, name: string) {
    let location = program.locations.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(program.program, name);
      program.locations.set(name, location);
    }
    return location;
  }

  private setUniform(program: Program, name: string, value: UniformInput) {
    const location = this.location(program, name);
    if (location === null) return;
    const { gl } = this;
    if (typeof value === 'number') gl.uniform1f(location, value);
    else if (Array.isArray(value)) {
      if (value.length === 2) gl.uniform2fv(location, value);
      else if (value.length === 3) gl.uniform3fv(location, value);
      else if (value.length === 4) gl.uniform4fv(location, value);
      else gl.uniform1fv(location, value);
    } else gl.uniform1i(location, value.i);
  }

  /** Allocates (or reuses) a render target. Release it when the frame no longer needs it. */
  acquire(w: number, h: number, format: 'half' | 'byte' = 'half', mips = false): Target {
    const width = Math.max(1, Math.round(w));
    const height = Math.max(1, Math.round(h));
    const key = `${width}x${height}:${format}:${mips}`;
    const free = this.pool.get(key);
    const target = free?.pop() ?? this.createTarget(width, height, format, mips);
    this.live.add(target);
    return target;
  }

  release(target: Target) {
    if (!this.live.delete(target)) return;
    const key = `${target.w}x${target.h}:${target.format}:${target.mips}`;
    const list = this.pool.get(key) ?? [];
    list.push(target);
    this.pool.set(key, list);
  }

  private createTarget(w: number, h: number, format: 'half' | 'byte', mips: boolean): Target {
    const { gl } = this;
    const useHalf = format === 'half' && this.halfFloat;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, useHalf ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h, mips, format: useHalf ? 'half' : 'byte' };
  }

  /** Regenerates the mip chain of a target (call after drawing into a `mips` target). */
  generateMips(target: Target) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Uploads an image/video/canvas frame as a texture, optionally with mipmaps. Y is flipped so uv.y points up. */
  uploadTexture(source: TexImageSource, previous?: WebGLTexture, mips = true): WebGLTexture {
    const { gl } = this;
    const tex = previous ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /** A 1x1 solid-colour texture (used for absent depth / mask channels). */
  solidTexture(r: number, g: number, b: number, a = 255): WebGLTexture {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  /** One full-screen draw. `target` null draws to the canvas. */
  draw(program: Program, to: Target | null, samplers: Record<string, SamplerInput>, uniforms: Record<string, UniformInput>) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
    gl.viewport(0, 0, to ? to.w : gl.drawingBufferWidth, to ? to.h : gl.drawingBufferHeight);
    gl.useProgram(program.program);
    let unit = 0;
    for (const [name, input] of Object.entries(samplers)) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, 'tex' in input ? input.tex : input);
      this.setUniform(program, name, { i: unit });
      unit++;
    }
    for (const [name, value] of Object.entries(uniforms)) this.setUniform(program, name, value);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Reads back a target (or the canvas when null) as RGBA bytes, rows bottom-up. For tests and measurement only. */
  read(from: Target | null, x = 0, y = 0, w = 1, h = 1): Uint8Array {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, from ? from.fbo : null);
    const out = new Uint8Array(w * h * 4);
    if (from && from.format === 'half') {
      const half = new Float32Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, half);
      for (let i = 0; i < half.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(half[i] * 255)));
    } else gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }

  /** Blocks until the GPU has finished everything queued so far; used by the cost measurements. */
  finish() {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  dispose() {
    const { gl } = this;
    for (const { program } of this.programs.values()) gl.deleteProgram(program);
    this.programs.clear();
    for (const list of this.pool.values()) for (const target of list) { gl.deleteTexture(target.tex); gl.deleteFramebuffer(target.fbo); }
    for (const target of this.live) { gl.deleteTexture(target.tex); gl.deleteFramebuffer(target.fbo); }
    this.pool.clear();
    this.live.clear();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
