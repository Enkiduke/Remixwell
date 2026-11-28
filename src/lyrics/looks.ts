import type { LyricStyle } from '../types';
import { DEFAULT_LYRIC_STYLE } from './defaultStyle';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

function look(patch: DeepPartial<LyricStyle>): LyricStyle {
  const base = DEFAULT_LYRIC_STYLE;
  return {
    ...base,
    ...patch,
    typography: { ...base.typography, ...patch.typography },
    fill: { ...base.fill, ...patch.fill },
    highlight: { ...base.highlight, ...patch.highlight },
    stroke: { ...base.stroke, ...patch.stroke },
    shadow: { ...base.shadow, ...patch.shadow },
    glow: { ...base.glow, ...patch.glow },
    motion: { ...base.motion, ...patch.motion },
    layout: { ...base.layout, ...patch.layout },
  } as LyricStyle;
}

/** One-click lyric styles. Each is a complete style the user can then fine-tune. */
export const LYRIC_LOOKS: Array<{ id: string; label: string; style: LyricStyle; preview: { font: string; color: string; weight: number; transform?: string; italic?: boolean; glow?: string } }> = [
  {
    id: 'dreamy', label: 'Dreamy glow', style: DEFAULT_LYRIC_STYLE,
    preview: { font: 'Roboto', color: '#e0f0ff', weight: 600, glow: '#8fd8ff' },
  },
  {
    id: 'caption', label: 'Clean caption',
    style: look({
      displayMode: 'caption', highlightMode: 'word', highlightStyle: 'karaoke',
      typography: { fontFamily: 'Inter', fontSize: 46, fontWeight: 600, letterSpacing: 0, wordSpacing: 4, lineHeight: 1.3 },
      fill: { color: 'rgba(255,255,255,0.75)' },
      highlight: { color: '#ffffff', secondaryColor: '#ffd84d' },
      glow: { enabled: false, size: 0 }, stroke: { enabled: false, width: 0 },
      shadow: { enabled: true, blur: 8, color: 'rgba(0,0,0,0.6)' },
      motion: { breath: 0, float: 0, bounce: 0, pulse: 0 },
      layout: { position: 'bottom', anchorY: 0.86, backgroundPanel: true, panelColor: '#000000', panelOpacity: 0.45, previousNextOpacity: 0 },
    }),
    preview: { font: 'Inter', color: '#ffffff', weight: 600 },
  },
  {
    id: 'poster', label: 'Bold poster',
    style: look({
      displayMode: 'poster', highlightMode: 'word', highlightStyle: 'pop',
      typography: { fontFamily: 'Bebas Neue', fontSize: 132, fontWeight: 400, transform: 'uppercase', letterSpacing: 4, lineHeight: 1 },
      fill: { color: '#ffffff' }, highlight: { color: '#ffffff', secondaryColor: '#ff4d6d' },
      glow: { enabled: false, size: 0 }, shadow: { enabled: true, blur: 24, color: 'rgba(0,0,0,0.55)' },
    }),
    preview: { font: 'Bebas Neue', color: '#ffffff', weight: 400, transform: 'uppercase' },
  },
  {
    id: 'neon', label: 'Neon',
    style: look({
      theme: 'neon', displayMode: 'single', highlightMode: 'glow', highlightStyle: 'neonFlash',
      typography: { fontFamily: 'Righteous', fontSize: 84, fontWeight: 400, letterSpacing: 3 },
      fill: { color: '#ffe6fb' }, highlight: { color: '#ffffff', secondaryColor: '#ff3df2' },
      glow: { enabled: true, color: '#ff3df2', size: 34 },
    }),
    preview: { font: 'Righteous', color: '#ffe6fb', weight: 400, glow: '#ff3df2' },
  },
  {
    id: 'karaoke', label: 'Karaoke',
    style: look({
      displayMode: 'threeLine', highlightMode: 'letter', highlightStyle: 'karaoke',
      typography: { fontFamily: 'Montserrat', fontSize: 70, fontWeight: 800, letterSpacing: 1, wordSpacing: 6 },
      fill: { color: 'rgba(255,255,255,0.55)' }, highlight: { color: '#ffe14d', secondaryColor: '#ff9e1f' },
      glow: { enabled: false, size: 0 }, stroke: { enabled: true, color: 'rgba(0,0,0,0.6)', width: 2 },
    }),
    preview: { font: 'Montserrat', color: '#ffe14d', weight: 800 },
  },
  {
    id: 'typewriter', label: 'Typewriter',
    style: look({
      displayMode: 'typewriter', highlightMode: 'letter', highlightStyle: 'fadeTrail',
      typography: { fontFamily: 'Space Grotesk', fontSize: 58, fontWeight: 500, letterSpacing: 2 },
      fill: { color: '#f2efe6' }, glow: { enabled: false, size: 0 },
      motion: { breath: 0, float: 0 },
    }),
    preview: { font: 'Space Grotesk', color: '#f2efe6', weight: 500 },
  },
  {
    id: 'handwritten', label: 'Handwritten',
    style: look({
      displayMode: 'floating', highlightMode: 'word', highlightStyle: 'handwritten',
      typography: { fontFamily: 'Caveat', fontSize: 96, fontWeight: 600, letterSpacing: 0 },
      fill: { color: '#fff6e8' }, glow: { enabled: true, color: 'rgba(255,220,170,0.5)', size: 14 },
    }),
    preview: { font: 'Caveat', color: '#fff6e8', weight: 600 },
  },
  {
    id: 'elegant', label: 'Elegant serif',
    style: look({
      theme: 'cream', displayMode: 'stacked', highlightMode: 'line', highlightStyle: 'blurIn',
      typography: { fontFamily: 'Playfair Display', fontSize: 72, fontWeight: 500, italic: true, letterSpacing: 1 },
      fill: { color: '#f7ecd9' }, highlight: { color: '#fff8ec', secondaryColor: '#e8c58a' },
      glow: { enabled: true, color: 'rgba(255,230,190,0.35)', size: 16 },
    }),
    preview: { font: 'Playfair Display', color: '#f7ecd9', weight: 500, italic: true },
  },
];
