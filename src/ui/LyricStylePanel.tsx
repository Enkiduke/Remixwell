import { useEffect, useState } from 'react';
import { Button, Dropdown, Input, Option } from '@fluentui/react-components';
import { DEFAULT_IMPORTED_GOOGLE_FONTS, loadGoogleFont, parseGoogleFontInput } from '../fonts/googleFonts';
import { LYRIC_LOOKS } from '../lyrics/looks';
import { useEditor } from '../project/store';
import type { LyricDisplayMode, LyricHighlightMode, LyricStyle, TextHighlightStyle, TextTransformMode } from '../types';
import { Chips, ColorField, Slider, Toggle, pct, px } from './controls';

const DISPLAY_MODES: Array<{ value: LyricDisplayMode; label: string }> = [
  { value: 'single', label: 'Single' }, { value: 'threeLine', label: 'Three line' }, { value: 'stacked', label: 'Stacked' },
  { value: 'paragraph', label: 'Paragraph' }, { value: 'typewriter', label: 'Typewriter' }, { value: 'floating', label: 'Floating' },
  { value: 'caption', label: 'Caption' }, { value: 'poster', label: 'Poster' },
];
const HIGHLIGHT_MODES: Array<{ value: LyricHighlightMode; label: string }> = [
  { value: 'off', label: 'Off' }, { value: 'letter', label: 'Letters' }, { value: 'word', label: 'Words' }, { value: 'line', label: 'Line' },
  { value: 'underline', label: 'Underline' }, { value: 'background', label: 'Wipe' }, { value: 'glow', label: 'Glow' },
];
const HIGHLIGHT_STYLES: Array<{ value: TextHighlightStyle; label: string }> = [
  { value: 'karaoke', label: 'Karaoke' }, { value: 'pop', label: 'Pop' }, { value: 'neonFlash', label: 'Neon flash' },
  { value: 'handwritten', label: 'Handwritten' }, { value: 'bounce', label: 'Bounce' }, { value: 'pulse', label: 'Pulse' },
  { value: 'shake', label: 'Shake' }, { value: 'blurIn', label: 'Blur in' }, { value: 'scatter', label: 'Scatter' },
  { value: 'fadeTrail', label: 'Fade trail' }, { value: 'chromatic', label: 'RGB split' },
];

type AccId = 'looks' | 'text' | 'highlight' | 'colors' | 'position' | 'motion';

export function LyricStylePanel() {
  const style = useEditor((s) => s.project.lyricStyle);
  const fonts = useEditor((s) => s.project.fonts);
  const { setLyricStyle, addFonts } = useEditor.getState();
  const [open, setOpen] = useState<AccId>('looks');
  const set = <K extends keyof LyricStyle>(key: K, patch: Partial<LyricStyle[K]> | LyricStyle[K], merge?: string) =>
    setLyricStyle({ ...style, [key]: typeof patch === 'object' ? { ...(style[key] as object), ...patch } : patch }, merge ?? `ls:${String(key)}:${typeof patch === 'object' ? Object.keys(patch).join() : ''}`);

  const allFonts = [...DEFAULT_IMPORTED_GOOGLE_FONTS, ...fonts];
  // Load every offered font's CSS so the look previews and dropdown render in their own faces.
  useEffect(() => { for (const f of allFonts) loadGoogleFont(f); }, [allFonts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const [fontQuery, setFontQuery] = useState('');
  const [fontError, setFontError] = useState('');
  const t = style.typography;

  const head = (id: AccId, label: string) => (
    <button className={`acc-head${open === id ? ' open' : ''}`} onClick={() => setOpen(open === id ? 'looks' : id)}>{label}<span>{open === id ? '−' : '+'}</span></button>
  );

  return (
    <>
      {head('looks', 'Looks')}
      {open === 'looks' && (
        <div className="tile-grid" style={{ marginBottom: 8 }}>
          {LYRIC_LOOKS.map((look) => (
            <button key={look.id} className="tile" onClick={() => setLyricStyle(look.style, `look:${look.id}`)}>
              <div className="tile-art look-art">
                <span style={{
                  fontFamily: `"${look.preview.font}"`, color: look.preview.color, fontWeight: look.preview.weight,
                  textTransform: look.preview.transform as never, fontStyle: look.preview.italic ? 'italic' : undefined,
                  textShadow: look.preview.glow ? `0 0 12px ${look.preview.glow}` : '0 2px 6px rgba(0,0,0,.6)',
                }}>Your lyrics</span>
              </div>
              <div className="tile-label">{look.label}</div>
            </button>
          ))}
        </div>
      )}

      {head('text', 'Text')}
      {open === 'text' && (
        <div className="acc-body">
          <div className="field">
            <span className="label">Font</span>
            <Dropdown
              value={t.fontFamily} selectedOptions={[t.fontFamily]} style={{ width: '100%', minWidth: 0 }}
              onOptionSelect={(_, d) => d.optionValue && set('typography', { fontFamily: d.optionValue })}
            >
              {allFonts.map((f) => <Option key={f.family} value={f.family} text={f.family}><span style={{ fontFamily: `"${f.family}"`, fontSize: 15 }}>{f.family}</span></Option>)}
            </Dropdown>
            <div className="row" style={{ marginTop: 6 }}>
              <Input size="small" style={{ flex: 1, minWidth: 0 }} placeholder="Add a Google Font (name or link)" value={fontQuery} onChange={(_, d) => { setFontQuery(d.value); setFontError(''); }} />
              <Button size="small" disabled={!fontQuery.trim()} onClick={() => {
                try {
                  const parsed = parseGoogleFontInput(fontQuery);
                  parsed.forEach(loadGoogleFont);
                  addFonts(parsed);
                  set('typography', { fontFamily: parsed[0].family });
                  setFontQuery('');
                } catch (error) { setFontError((error as Error).message); }
              }}>Add</Button>
            </div>
            {fontError && <div className="hint" style={{ color: 'var(--danger)' }}>{fontError}</div>}
          </div>
          <Chips label="Layout" value={style.displayMode} options={DISPLAY_MODES} onChange={(v) => setLyricStyle({ ...style, displayMode: v })} columns={4} />
          <Slider label="Size" value={t.fontSize} min={20} max={180} step={1} format={px} onChange={(v) => set('typography', { fontSize: v })} />
          <Slider label="Weight" value={t.fontWeight} min={100} max={900} step={100} format={(v) => String(v)} onChange={(v) => set('typography', { fontWeight: v })} />
          <Slider label="Letter spacing" value={t.letterSpacing} min={-4} max={30} step={0.5} format={px} onChange={(v) => set('typography', { letterSpacing: v })} />
          <Slider label="Word spacing" value={t.wordSpacing} min={0} max={40} step={1} format={px} onChange={(v) => set('typography', { wordSpacing: v })} />
          <Slider label="Line height" value={t.lineHeight} min={0.8} max={2.8} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => set('typography', { lineHeight: v })} />
          <Chips value={t.transform} columns={4} onChange={(v: TextTransformMode) => set('typography', { transform: v })}
            options={[{ value: 'none', label: 'Aa' }, { value: 'uppercase', label: 'AA' }, { value: 'lowercase', label: 'aa' }, { value: 'title', label: 'Title' }]} />
          <Toggle label="Italic" value={t.italic} onChange={(v) => set('typography', { italic: v })} />
        </div>
      )}

      {head('highlight', 'Highlight & animation')}
      {open === 'highlight' && (
        <div className="acc-body">
          <Chips label="Highlight" value={style.highlightMode} options={HIGHLIGHT_MODES} onChange={(v) => setLyricStyle({ ...style, highlightMode: v })} columns={4} />
          <Chips label="Animation" value={style.highlightStyle} options={HIGHLIGHT_STYLES} onChange={(v) => setLyricStyle({ ...style, highlightStyle: v })} />
          <Slider label="Highlight strength" value={style.highlight.opacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set('highlight', { opacity: v })} />
        </div>
      )}

      {head('colors', 'Colours & glow')}
      {open === 'colors' && (
        <div className="acc-body">
          <Chips label="Fill" value={style.fill.mode} columns={3} onChange={(v) => set('fill', { mode: v })}
            options={[{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }, { value: 'shine', label: 'Shine' }]} />
          <ColorField label="Text" value={style.fill.color} onChange={(v) => set('fill', { color: v })} />
          {style.fill.mode !== 'solid' && <ColorField label="Text 2" value={style.fill.secondaryColor} onChange={(v) => set('fill', { secondaryColor: v })} />}
          <ColorField label="Highlight" value={style.highlight.color} onChange={(v) => set('highlight', { color: v })} />
          <ColorField label="Accent" value={style.highlight.secondaryColor} onChange={(v) => set('highlight', { secondaryColor: v })} />
          <Slider label="Text opacity" value={style.fill.opacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set('fill', { opacity: v })} />
          <ColorField label="Outline" value={style.stroke.color} onChange={(v) => set('stroke', { color: v })} />
          <Slider label="Outline width" value={style.stroke.width} min={0} max={8} step={0.1} format={(v) => `${v.toFixed(1)}px`} onChange={(v) => set('stroke', { width: v, enabled: v > 0 })} />
          <ColorField label="Shadow" value={style.shadow.color} onChange={(v) => set('shadow', { color: v })} />
          <Slider label="Shadow blur" value={style.shadow.blur} min={0} max={40} step={1} format={px} onChange={(v) => set('shadow', { blur: v, enabled: v > 0 })} />
          <ColorField label="Glow" value={style.glow.color} onChange={(v) => set('glow', { color: v })} />
          <Slider label="Glow size" value={style.glow.size} min={0} max={60} step={1} format={px} onChange={(v) => set('glow', { size: v, enabled: v > 0 })} />
        </div>
      )}

      {head('position', 'Position')}
      {open === 'position' && (
        <div className="acc-body">
          <Chips value={style.layout.position} columns={4} onChange={(v) => set('layout', { position: v })}
            options={[{ value: 'top', label: 'Top' }, { value: 'center', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }, { value: 'custom', label: 'Custom' }]} />
          <Slider label="Horizontal" value={style.layout.anchorX} min={0.05} max={0.95} step={0.01} format={pct} reset={0.5} onChange={(v) => set('layout', { anchorX: v, position: 'custom' })} />
          <Slider label="Vertical" value={style.layout.anchorY} min={0.08} max={0.92} step={0.01} format={pct} onChange={(v) => set('layout', { anchorY: v, position: 'custom' })} />
          <Slider label="Line width" value={style.layout.wrapWidth || t.maxWidth} min={0.25} max={0.98} step={0.01} format={pct} onChange={(v) => setLyricStyle({ ...style, layout: { ...style.layout, wrapWidth: v }, typography: { ...t, maxWidth: v } }, 'ls:width')} />
          <Slider label="Rotation" value={style.layout.rotation} min={-30} max={30} step={1} format={(v) => `${v}°`} reset={0} onChange={(v) => set('layout', { rotation: v })} />
          <Slider label="Previous / next lines" value={style.layout.previousNextOpacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set('layout', { previousNextOpacity: v })} />
          <Toggle label="Background panel" value={style.layout.backgroundPanel} onChange={(v) => set('layout', { backgroundPanel: v })} />
          {style.layout.backgroundPanel && (
            <>
              <ColorField label="Panel colour" value={style.layout.panelColor} onChange={(v) => set('layout', { panelColor: v })} />
              <Slider label="Panel opacity" value={style.layout.panelOpacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set('layout', { panelOpacity: v })} />
            </>
          )}
        </div>
      )}

      {head('motion', 'Motion')}
      {open === 'motion' && (
        <div className="acc-body">
          {([
            ['intensity', 'Overall', 1], ['breath', 'Breathe', 1], ['float', 'Float', 24], ['bounce', 'Bounce', 1], ['pulse', 'Pulse', 1],
            ['shake', 'Shake', 1], ['blurIn', 'Blur in', 1], ['scatter', 'Scatter', 1], ['fadeTrail', 'Fade trail', 1], ['chromaticSplit', 'RGB split', 1],
          ] as Array<[keyof LyricStyle['motion'], string, number]>).map(([key, label, max]) => (
            <Slider key={key} label={label} value={style.motion[key]} min={0} max={max} step={max > 1 ? 1 : 0.01}
              format={max > 1 ? (v) => v.toFixed(0) : pct} onChange={(v) => set('motion', { [key]: v } as Partial<LyricStyle['motion']>)} />
          ))}
        </div>
      )}
    </>
  );
}
