/**
 * Effects are data. An effect declares its id, its parameter schema and the shader passes that implement it; the UI is
 * generated from the schema, presets are just stacks of instances, and none of it imports a GL context, so tests and
 * panels can use the same definitions as the renderer.
 */

export type ParamValue = number | string | boolean;
export type ParamValues = Record<string, ParamValue>;

interface ParamBase {
  key: string;
  label: string;
  /** One line shown as a tooltip. */
  help?: string;
}

export interface NumberParam extends ParamBase {
  type: 'number';
  default: number;
  min: number;
  max: number;
  step?: number;
  /** Shown after the value, e.g. "px" or "s". */
  unit?: string;
}

export interface ColorParam extends ParamBase {
  type: 'color';
  default: string;
}

export interface SelectParam extends ParamBase {
  type: 'select';
  default: string;
  options: Array<{ value: string; label: string }>;
}

export interface BoolParam extends ParamBase {
  type: 'bool';
  default: boolean;
}

export type ParamDef = NumberParam | ColorParam | SelectParam | BoolParam;

export type EffectCategory = 'Light' | 'Distort' | 'Color' | 'Stylize' | 'Texture' | 'Atmosphere' | 'Depth';

export type PassScale = number;

export interface PassUniformContext {
  params: ParamValues;
  /** Scene-local time in seconds (already scaled by the scene's motion). */
  time: number;
  width: number;
  height: number;
}

export type UniformValue = number | number[];

/** One fragment-shader pass. Inputs name the samplers the shader reads; the runtime declares them. */
export interface PassDef {
  /** Unique within the effect; later passes read this pass's output by id. */
  id: string;
  /** GLSL fragment body (after the shared header). It writes `o`. */
  frag: string;
  /** Output resolution as a fraction of the stack resolution (default 1). */
  scale?: PassScale;
  /** Fixed output size in pixels, for small data targets (statistics, light locators). Overrides scale. */
  size?: [number, number];
  /** 8-bit target instead of half-float (data textures such as the light locator are half-float anyway). */
  format?: 'half' | 'byte';
  /** Build mipmaps for the output so later passes can use textureLod (blur-free soft sampling). */
  mips?: boolean;
  /** sampler uniform name -> 'input' | 'depth' | 'mask' | earlier pass id. Defaults to { uSrc: 'input' }. */
  inputs?: Record<string, string>;
  /** Extra per-pass uniforms beyond the schema parameters and the shared frame uniforms. */
  uniforms?: (context: PassUniformContext) => Record<string, UniformValue>;
}

export interface EffectDef {
  id: string;
  label: string;
  category: EffectCategory;
  description: string;
  params: ParamDef[];
  passes: PassDef[];
  /** Audio drives this effect through the shared band uniforms, scaled by the effect's own "React" parameter. */
  reactive?: boolean;
  /** Reads the depth channel of the G-buffer (a stand-in is used until a depth map exists). */
  needsDepth?: boolean;
  /** Approximate relative cost, used by the UI to warn about heavy stacks (1 = a single cheap pass). */
  cost?: number;
}

export interface EffectInstance {
  /** Unique within its stack; lets the UI reorder without losing identity. */
  id: string;
  /** Registry id. */
  type: string;
  enabled: boolean;
  params: ParamValues;
}

export type WorldCategory = 'Abstract' | 'Scenic' | 'Space' | 'Retro' | 'Organic';

export interface WorldDef {
  id: string;
  label: string;
  category: WorldCategory;
  description: string;
  params: ParamDef[];
  /** Default palette: dark, mid, bright. */
  colors: [string, string, string];
  /** Default loop length in seconds. Every world repeats exactly after this long. */
  loopSeconds: number;
  frag: string;
  /** Low-frequency world that survives rendering at reduced resolution (the quality tiers use this). */
  soft?: boolean;
}
