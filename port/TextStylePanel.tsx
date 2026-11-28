import React, { useState } from 'react';
import type { LyricDisplayMode, LyricHighlightMode, LyricStyle, TextHighlightStyle, TextTransformMode } from '../types';
import type { ImportedGoogleFont } from '../fonts/googleFonts';
import { ensureCanvasFont, loadGoogleFont, mergeImportedGoogleFonts, parseGoogleFontInput } from '../fonts/googleFonts';
import { colorInputValue } from '../utils/color';

interface Props {
  value: LyricStyle;
  onChange: (style: LyricStyle) => void;
  importedFonts: ImportedGoogleFont[];
  onImportedFontsChange: (fonts: ImportedGoogleFont[]) => void;
}

type Tab = 'type' | 'highlight' | 'motion' | 'layout' | 'effects';

const FONT_IMPORT_PLACEHOLDER = '@import url("https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&display=swap");';

const DISPLAY_MODES: Array<{ value: LyricDisplayMode; label: string }> = [
  { value: 'single', label: 'Single' },
  { value: 'threeLine', label: 'Three line' },
  { value: 'stacked', label: 'Stacked' },
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'floating', label: 'Floating' },
  { value: 'caption', label: 'Caption' },
  { value: 'poster', label: 'Poster' },
];

const HIGHLIGHT_MODES: Array<{ value: LyricHighlightMode; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'letter', label: 'Letters' },
  { value: 'word', label: 'Words' },
  { value: 'line', label: 'Line' },
  { value: 'underline', label: 'Underline' },
  { value: 'background', label: 'Wipe' },
  { value: 'glow', label: 'Glow' },
];

const HIGHLIGHT_STYLES: Array<{ value: TextHighlightStyle; label: string }> = [
  { value: 'karaoke', label: 'Karaoke' },
  { value: 'pop', label: 'Pop' },
  { value: 'neonFlash', label: 'Neon Flash' },
  { value: 'handwritten', label: 'Handwritten' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'shake', label: 'Shake' },
  { value: 'blurIn', label: 'Blur In' },
  { value: 'scatter', label: 'Scatter in' },
  { value: 'fadeTrail', label: 'Fade Trail' },
  { value: 'chromatic', label: 'RGB Split' },
];

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function precisePercent(value: number) {
  return `${(Math.round(value * 1000) / 10).toFixed(1)}%`;
}

export const TextStylePanel: React.FC<Props> = ({ value, onChange, importedFonts, onImportedFontsChange }) => {
  const [tab, setTab] = useState<Tab>('type');
  const [fontImportText, setFontImportText] = useState('');
  const [fontImportStatus, setFontImportStatus] = useState('');
  const set = (patch: Partial<LyricStyle>) => onChange({ ...value, ...patch });

  const selectFont = (fontFamily: string) => {
    const imported = importedFonts.find((font) => font.family === fontFamily);
    if (imported) {
      loadGoogleFont(imported);
      void ensureCanvasFont(imported.family, value.typography.fontWeight);
    }
    set({ typography: { ...value.typography, fontFamily } });
  };

  const handleImportFont = async () => {
    try {
      const parsed = parseGoogleFontInput(fontImportText);
      parsed.forEach(loadGoogleFont);
      await Promise.all(parsed.map((font) => ensureCanvasFont(font.family, value.typography.fontWeight)));
      const merged = mergeImportedGoogleFonts(importedFonts, parsed);
      onImportedFontsChange(merged);
      selectFont(parsed[0].family);
      setFontImportText('');
      setFontImportStatus(parsed.length === 1 ? `Added ${parsed[0].family}` : `Added ${parsed.length} fonts`);
    } catch (error) {
      setFontImportStatus((error as Error).message);
    }
  };

  return (
    <div className="text-style-panel">
      <h3>✍️ Lyric Style</h3>
      <div className="mini-tabs">
        {([
          ['type', 'Type'],
          ['highlight', 'Highlight'],
          ['motion', 'Motion'],
          ['layout', 'Layout'],
          ['effects', 'FX'],
        ] as Array<[Tab, string]>).map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'type' && (
        <>
          <div className="style-section">
            <label>Display mode</label>
            <select value={value.displayMode} onChange={(e) => set({ displayMode: e.target.value as LyricDisplayMode })}>
              {DISPLAY_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
            </select>
          </div>
          <div className="style-section">
            <label>Font</label>
            <select value={value.typography.fontFamily} onChange={(e) => selectFont(e.target.value)}>
              <optgroup label="Imported Fonts">
                {importedFonts.map((font) => <option key={font.family} value={font.family}>{font.family}</option>)}
              </optgroup>
            </select>
          </div>
          <div className="font-import-box">
            <label>Import Google Font</label>
            <textarea
              value={fontImportText}
              onChange={(e) => setFontImportText(e.target.value)}
              placeholder={FONT_IMPORT_PLACEHOLDER}
              rows={3}
            />
            <button className="btn btn-secondary btn-block" onClick={handleImportFont} disabled={!fontImportText.trim()}>
              Add Font
            </button>
            {fontImportStatus && <small>{fontImportStatus}</small>}
          </div>
          <div className="control-grid two">
            <label>Size: {value.typography.fontSize}px<input type="range" min={24} max={150} value={value.typography.fontSize} onChange={(e) => set({ typography: { ...value.typography, fontSize: +e.target.value } })} /></label>
            <label>Weight: {value.typography.fontWeight}<input type="range" min={100} max={900} step={100} value={value.typography.fontWeight} onChange={(e) => set({ typography: { ...value.typography, fontWeight: +e.target.value } })} /></label>
            <label>Letter: {value.typography.letterSpacing}px<input type="range" min={-2} max={24} value={value.typography.letterSpacing} onChange={(e) => set({ typography: { ...value.typography, letterSpacing: +e.target.value } })} /></label>
            <label>Word: {value.typography.wordSpacing}px<input type="range" min={0} max={40} value={value.typography.wordSpacing} onChange={(e) => set({ typography: { ...value.typography, wordSpacing: +e.target.value } })} /></label>
            <label>Line: {value.typography.lineHeight.toFixed(1)}<input type="range" min={1} max={2.8} step={0.1} value={value.typography.lineHeight} onChange={(e) => set({ typography: { ...value.typography, lineHeight: +e.target.value } })} /></label>
            <label>Max width: {precisePercent(value.layout.wrapWidth || value.typography.maxWidth)}<input type="range" min={0.25} max={0.98} step={0.005} value={value.layout.wrapWidth || value.typography.maxWidth} onChange={(e) => {
              const width = +e.target.value;
              set({
                typography: { ...value.typography, maxWidth: width },
                layout: { ...value.layout, wrapWidth: width },
              });
            }} /></label>
          </div>
          <div className="segmented-row">
            {([
              ['none', 'None'],
              ['uppercase', 'Upper'],
              ['lowercase', 'Lower'],
              ['title', 'Title'],
            ] as Array<[TextTransformMode, string]>).map(([mode, label]) => (
              <button key={mode} className={value.typography.transform === mode ? 'active' : ''} onClick={() => set({ typography: { ...value.typography, transform: mode } })}>{label}</button>
            ))}
          </div>
          <label className="effect-toggle"><input type="checkbox" checked={value.typography.italic} onChange={(e) => set({ typography: { ...value.typography, italic: e.target.checked } })} /><span>Italic</span></label>
        </>
      )}

      {tab === 'highlight' && (
        <>
          <div className="style-section">
            <label>Highlight mode</label>
            <div className="mode-grid">
              {HIGHLIGHT_MODES.map((mode) => (
                <button key={mode.value} className={value.highlightMode === mode.value ? 'active' : ''} onClick={() => set({ highlightMode: mode.value })}>{mode.label}</button>
              ))}
            </div>
          </div>
          <div className="style-section">
            <label>Highlight style</label>
            <select value={value.highlightStyle} onChange={(e) => set({ highlightStyle: e.target.value as TextHighlightStyle })}>
              {HIGHLIGHT_STYLES.map((style) => <option key={style.value} value={style.value}>{style.label}</option>)}
            </select>
          </div>
          <div className="color-row expanded">
            <label>Text<input type="color" value={colorInputValue(value.highlight.color)} onChange={(e) => set({ highlight: { ...value.highlight, color: e.target.value } })} /></label>
            <label>Accent<input type="color" value={colorInputValue(value.highlight.secondaryColor)} onChange={(e) => set({ highlight: { ...value.highlight, secondaryColor: e.target.value } })} /></label>
            <label>Panel<input type="color" value={colorInputValue(value.highlight.backgroundColor)} onChange={(e) => set({ highlight: { ...value.highlight, backgroundColor: e.target.value } })} /></label>
            <label>Line<input type="color" value={colorInputValue(value.highlight.underlineColor)} onChange={(e) => set({ highlight: { ...value.highlight, underlineColor: e.target.value } })} /></label>
          </div>
          <label className="range-label">Highlight opacity: {percent(value.highlight.opacity)}<input type="range" min={0} max={1} step={0.01} value={value.highlight.opacity} onChange={(e) => set({ highlight: { ...value.highlight, opacity: +e.target.value } })} /></label>
        </>
      )}

      {tab === 'motion' && (
        <div className="control-grid two">
          {([
            ['intensity', 'Intensity'],
            ['breath', 'Breath'],
            ['float', 'Float'],
            ['bounce', 'Bounce'],
            ['pulse', 'Pulse'],
            ['shake', 'Shake'],
            ['blurIn', 'Blur in'],
            ['scatter', 'Scatter'],
            ['fadeTrail', 'Fade trail'],
            ['chromaticSplit', 'RGB split'],
          ] as Array<[keyof LyricStyle['motion'], string]>).map(([key, label]) => (
            <label key={key}>{label}: {key === 'float' ? value.motion[key].toFixed(0) : percent(value.motion[key])}<input type="range" min={0} max={key === 'float' ? 24 : 1} step={key === 'float' ? 1 : 0.01} value={value.motion[key]} onChange={(e) => set({ motion: { ...value.motion, [key]: +e.target.value } })} /></label>
          ))}
        </div>
      )}

      {tab === 'layout' && (
        <>
          <div className="segmented-row">
            {([
              ['top', 'Top'],
              ['center', 'Center'],
              ['bottom', 'Bottom'],
              ['custom', 'Custom'],
            ] as const).map(([position, label]) => (
              <button key={position} className={value.layout.position === position ? 'active' : ''} onClick={() => set({ layout: { ...value.layout, position } })}>{label}</button>
            ))}
          </div>
          <div className="control-grid two">
            <label>X: {percent(value.layout.anchorX)}<input type="range" min={0.05} max={0.95} step={0.01} value={value.layout.anchorX} onChange={(e) => set({ layout: { ...value.layout, anchorX: +e.target.value, position: 'custom' } })} /></label>
            <label>Y: {percent(value.layout.anchorY)}<input type="range" min={0.08} max={0.92} step={0.01} value={value.layout.anchorY} onChange={(e) => set({ layout: { ...value.layout, anchorY: +e.target.value, position: 'custom' } })} /></label>
            <label>Offset X: {value.layout.offsetX}px<input type="range" min={-400} max={400} value={value.layout.offsetX} onChange={(e) => set({ layout: { ...value.layout, offsetX: +e.target.value } })} /></label>
            <label>Offset Y: {value.layout.offsetY}px<input type="range" min={-300} max={300} value={value.layout.offsetY} onChange={(e) => set({ layout: { ...value.layout, offsetY: +e.target.value } })} /></label>
            <label>Rotation: {value.layout.rotation}deg<input type="range" min={-30} max={30} value={value.layout.rotation} onChange={(e) => set({ layout: { ...value.layout, rotation: +e.target.value } })} /></label>
            <label>Line width: {precisePercent(value.layout.wrapWidth || value.typography.maxWidth)}<input type="range" min={0.25} max={0.98} step={0.005} value={value.layout.wrapWidth || value.typography.maxWidth} onChange={(e) => set({ layout: { ...value.layout, wrapWidth: +e.target.value } })} /></label>
            <label>Prev/next: {percent(value.layout.previousNextOpacity)}<input type="range" min={0} max={1} step={0.01} value={value.layout.previousNextOpacity} onChange={(e) => set({ layout: { ...value.layout, previousNextOpacity: +e.target.value } })} /></label>
          </div>
          <label className="effect-toggle"><input type="checkbox" checked={value.layout.backgroundPanel} onChange={(e) => set({ layout: { ...value.layout, backgroundPanel: e.target.checked } })} /><span>Lyric background panel</span></label>
          {value.layout.backgroundPanel && (
            <div className="control-grid two">
              <label>Panel color<input type="color" value={colorInputValue(value.layout.panelColor)} onChange={(e) => set({ layout: { ...value.layout, panelColor: e.target.value } })} /></label>
              <label>Opacity: {percent(value.layout.panelOpacity)}<input type="range" min={0} max={1} step={0.01} value={value.layout.panelOpacity} onChange={(e) => set({ layout: { ...value.layout, panelOpacity: +e.target.value } })} /></label>
            </div>
          )}
        </>
      )}

      {tab === 'effects' && (
        <>
          <div className="style-section">
            <label>Fill mode</label>
            <div className="segmented-row">
              {([
                ['solid', 'Solid'],
                ['gradient', 'Gradient'],
                ['shine', 'Shine'],
              ] as const).map(([mode, label]) => <button key={mode} className={value.fill.mode === mode ? 'active' : ''} onClick={() => set({ fill: { ...value.fill, mode } })}>{label}</button>)}
            </div>
          </div>
          <div className="color-row expanded">
            <label>Fill<input type="color" value={colorInputValue(value.fill.color)} onChange={(e) => set({ fill: { ...value.fill, color: e.target.value } })} /></label>
            <label>Fill 2<input type="color" value={colorInputValue(value.fill.secondaryColor)} onChange={(e) => set({ fill: { ...value.fill, secondaryColor: e.target.value } })} /></label>
            <label>Stroke<input type="color" value={colorInputValue(value.stroke.color)} onChange={(e) => set({ stroke: { ...value.stroke, color: e.target.value } })} /></label>
            <label>Shadow<input type="color" value={colorInputValue(value.shadow.color, '#000000')} onChange={(e) => set({ shadow: { ...value.shadow, color: e.target.value } })} /></label>
            <label>Glow<input type="color" value={colorInputValue(value.glow.color)} onChange={(e) => set({ glow: { ...value.glow, color: e.target.value } })} /></label>
          </div>
          <div className="control-grid two">
            <label>Fill opacity: {percent(value.fill.opacity)}<input type="range" min={0} max={1} step={0.01} value={value.fill.opacity} onChange={(e) => set({ fill: { ...value.fill, opacity: +e.target.value } })} /></label>
            <label>Stroke width: {value.stroke.width}px<input type="range" min={0} max={8} step={0.1} value={value.stroke.width} onChange={(e) => set({ stroke: { ...value.stroke, width: +e.target.value, enabled: +e.target.value > 0 } })} /></label>
            <label>Shadow blur: {value.shadow.blur}px<input type="range" min={0} max={40} value={value.shadow.blur} onChange={(e) => set({ shadow: { ...value.shadow, blur: +e.target.value, enabled: +e.target.value > 0 } })} /></label>
            <label>Glow size: {value.glow.size}px<input type="range" min={0} max={60} value={value.glow.size} onChange={(e) => set({ glow: { ...value.glow, size: +e.target.value, enabled: +e.target.value > 0 } })} /></label>
          </div>
        </>
      )}
    </div>
  );
};
