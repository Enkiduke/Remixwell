import React, { useState, useCallback } from 'react';
import { parseLRC, parsePlainText, exportLRC } from '../parser/lrc';
import type { LyricsData, LyricStyle } from '../types';
import type { ImportedGoogleFont } from '../fonts/googleFonts';
import { TextStylePanel } from './TextStylePanel';

interface Props {
  lyrics: LyricsData | null;
  lyricStyle: LyricStyle;
  importedFonts: ImportedGoogleFont[];
  onLyricsChange: (lyrics: LyricsData | null) => void;
  onLyricStyleChange: (style: LyricStyle) => void;
  onImportedFontsChange: (fonts: ImportedGoogleFont[]) => void;
  duration: number;
}

const LyricsEditorView: React.FC<Props> = ({
  lyrics,
  lyricStyle,
  importedFonts,
  onLyricsChange,
  onLyricStyleChange,
  onImportedFontsChange,
  duration,
}) => {
  const [inputText, setInputText] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  const detectFormat = useCallback((text: string): 'lrc' | 'text' => {
    const lines = text.split('\n').filter(l => l.trim());
    const lrcPattern = /\[\d{2}:\d{2}[.:]\d{2,3}\]/;
    const lrcCount = lines.filter(l => lrcPattern.test(l)).length;
    return lrcCount >= lines.length * 0.5 ? 'lrc' : 'text';
  }, []);

  const handleParse = useCallback(() => {
    if (!inputText.trim()) return;
    const format = detectFormat(inputText);
    const parsed = format === 'lrc'
      ? parseLRC(inputText)
      : parsePlainText(inputText, duration || 180);
    if (parsed.lines.length > 0) onLyricsChange(parsed);
  }, [inputText, duration, onLyricsChange, detectFormat]);

  const handleInputTextChange = useCallback((nextText: string) => {
    setInputText(nextText);
    if (lyrics) {
      onLyricsChange(null);
    }
  }, [lyrics, onLyricsChange]);

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result ?? '');
      setInputText(text);
      if (!text.trim()) {
        onLyricsChange(null);
        return;
      }
      const parsed = detectFormat(text) === 'lrc'
        ? parseLRC(text)
        : parsePlainText(text, duration || 180);
      onLyricsChange(parsed.lines.length > 0 ? parsed : null);
    };
    reader.readAsText(file);
    e.currentTarget.value = '';
  }, [duration, onLyricsChange, detectFormat]);

  const handleExport = useCallback(() => {
    if (!lyrics) return;
    const lrc = exportLRC(lyrics);
    const blob = new Blob([lrc], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lyrics.lrc';
    a.click();
    URL.revokeObjectURL(url);
  }, [lyrics]);

  const handleAutoAssign = useCallback(() => {
    if (!inputText.trim()) {
      alert('Paste lyrics into the text box first, one line per lyric.');
      return;
    }
    if (duration <= 0) {
      alert('Upload an audio file first.');
      return;
    }
    const lines = inputText.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      alert('Lyrics are empty.');
      return;
    }
    const interval = duration / lines.length;
    onLyricsChange({
      lines: lines.map((text, index) => ({
        id: index,
        startTime: index * interval,
        endTime: (index + 1) * interval,
        text,
      })),
    });
  }, [inputText, duration, onLyricsChange]);

  const lineCount = lyrics?.lines.length ?? 0;
  const canAutoAssign = inputText.trim().length > 0 && duration > 0;

  return (
    <div className="lyrics-editor">
      <div className="editor-header">
        <h3>📝 Lyrics</h3>
        <button
          className="collapse-toggle"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand Lyrics' : 'Collapse Lyrics'}
        >
          {collapsed ? '▸' : '▾'}
        </button>
      </div>

      {!collapsed && (
        <>
          <textarea
            className="lyrics-textarea"
            value={inputText}
            onChange={(e) => handleInputTextChange(e.target.value)}
            placeholder={'Paste lyrics, one line at a time...\n\nExample:\nSunlight on the window pane\nA quiet rhythm in the rain\nYour voice is glowing in my mind'}
            rows={10}
          />

          <div className="editor-actions lyrics-action-row">
            <button className="btn btn-primary" onClick={handleParse}>
              Parse Lyrics
            </button>
            <button
              className="btn btn-accent"
              onClick={handleAutoAssign}
              disabled={!canAutoAssign}
              title={!canAutoAssign ? 'Paste lyrics and upload audio first' : 'Evenly distribute timestamps across the audio'}
            >
              Auto Timing
            </button>
            <label className="btn btn-secondary">
              Import
              <input
                type="file"
                accept=".lrc,.txt"
                onClick={(e) => { e.currentTarget.value = ''; }}
                onChange={handleFileUpload}
                style={{ display: 'none' }}
              />
            </label>
          </div>

          <div className="editor-actions">
            {lyrics && (
              <button className="btn btn-secondary" onClick={handleExport}>
                💾 Export .lrc
              </button>
            )}
          </div>

      {lineCount > 0 && (
        <div className="lyrics-stats">
          ✅ Parsed {lineCount} lyric lines
          {lyrics?.title && <span> · {lyrics.title}</span>}
          {lyrics?.artist && <span> · {lyrics.artist}</span>}
        </div>
      )}

      {duration <= 0 && (
        <div className="lyrics-hint">
          💡 Upload audio, paste lyrics, then click Auto Timing.
        </div>
      )}

      <div className="style-divider" />
      <TextStylePanel
        value={lyricStyle}
        importedFonts={importedFonts}
        onChange={onLyricStyleChange}
        onImportedFontsChange={onImportedFontsChange}
      />
        </>
      )}
    </div>
  );
};

/** Memoized so unrelated app state (playback, export progress) doesn't re-render this panel. */
export const LyricsEditor = React.memo(LyricsEditorView);
