import { useEffect, useRef, useState } from 'react';
import { Button, Tab, TabList, Textarea, Tooltip } from '@fluentui/react-components';
import { Add24Regular, ArrowDownload24Regular, Delete24Regular, Dismiss16Regular, DocumentArrowUp24Regular, Timer24Regular, HandRight24Regular } from '@fluentui/react-icons';
import { exportLRC, parseLRC } from '../lyrics/lrc';
import { player, usePlayhead, usePlaying } from '../player/player';
import { useEditor } from '../project/store';
import { formatTime, projectDuration } from '../project/timeline';
import type { LyricsData } from '../types';
import { LyricStylePanel } from './LyricStylePanel';
import { toast } from './toast';

export function LyricsPanel() {
  const [tab, setTab] = useState<'words' | 'style'>('words');
  return (
    <>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as 'words' | 'style')} size="small" style={{ marginBottom: 8 }}>
        <Tab value="words">Words & timing</Tab>
        <Tab value="style">Style</Tab>
      </TabList>
      {tab === 'words' ? <Words /> : <LyricStylePanel />}
    </>
  );
}

const LRC_LINE = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/;
const isLrc = (text: string) => {
  const lines = text.split('\n').filter((l) => l.trim());
  return lines.length > 0 && lines.filter((l) => LRC_LINE.test(l)).length >= lines.length * 0.5;
};

/** Plain lines, untimed: spread over `span` seconds. */
function spread(lines: string[], span: number): LyricsData {
  const step = span / Math.max(1, lines.length);
  return { lines: lines.map((text, id) => ({ id, text, startTime: id * step, endTime: (id + 1) * step })) };
}

function Words() {
  const lyrics = useEditor((s) => s.project.lyrics);
  const setLyrics = useEditor((s) => s.setLyrics);
  return lyrics && lyrics.lines.length > 0 ? <LineEditor lyrics={lyrics} /> : <PasteBox onDone={setLyrics} />;
}

function PasteBox({ onDone }: { onDone: (lyrics: LyricsData) => void }) {
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const songLength = useEditor((s) => {
    const song = s.project.assets.find((a) => a.id === s.project.audio?.assetId);
    return song?.duration ?? projectDuration(s.project);
  });

  const apply = (raw: string) => {
    if (!raw.trim()) return;
    if (isLrc(raw)) {
      const parsed = parseLRC(raw);
      if (parsed.lines.length) { onDone(parsed); toast(`Imported ${parsed.lines.length} timed lines`); return; }
    }
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    onDone(spread(lines, songLength > 0 ? songLength : lines.length * 3));
    toast(`Added ${lines.length} lines, spread across the song. Use Tap to sync for exact timing.`);
  };

  return (
    <>
      <p className="hint">Paste your lyrics, one line per row. Timed .lrc text is detected automatically, and you can also import a file.</p>
      <Textarea
        value={text} onChange={(_, d) => setText(d.value)} resize="vertical" style={{ width: '100%', minHeight: 220 }}
        placeholder={'Sunlight on the window pane\nA quiet rhythm in the rain\n…'}
      />
      <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
        <Button appearance="primary" disabled={!text.trim()} onClick={() => apply(text)}>Add lyrics</Button>
        <Button icon={<DocumentArrowUp24Regular />} onClick={() => fileRef.current?.click()}>Import .lrc / .txt</Button>
      </div>
      <input ref={fileRef} type="file" accept=".lrc,.txt,text/plain" hidden onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) apply(await file.text());
      }} />
    </>
  );
}

function parseTime(value: string): number | null {
  const m = value.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 60 + Number(m[2]);
}

function TimeInput({ value, onCommit }: { value: number; onCommit: (t: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="time-input"
      value={draft ?? formatTime(value, true)}
      onFocus={(e) => { setDraft(formatTime(value, true)); e.target.select(); }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const t = draft === null ? null : parseTime(draft); if (t !== null) onCommit(t); setDraft(null); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); } }}
    />
  );
}

function LineEditor({ lyrics }: { lyrics: LyricsData }) {
  const { updateLyricLine, removeLyricLine, insertLyricLine, setLyrics } = useEditor.getState();
  const songLength = useEditor((s) => s.project.assets.find((a) => a.id === s.project.audio?.assetId)?.duration ?? 0);
  const time = usePlayhead();
  const [syncing, setSyncing] = useState(false);
  const activeId = [...lyrics.lines].reverse().find((l) => time >= l.startTime)?.id;
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the active line in view while playing.
  useEffect(() => {
    const row = listRef.current?.querySelector(`[data-line="${activeId}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const download = () => {
    const blob = new Blob([exportLRC(lyrics)], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${useEditor.getState().project.name || 'lyrics'}.lrc`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      {syncing ? <TapSync lyrics={lyrics} onExit={() => setSyncing(false)} /> : (
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
          <Tooltip content="Play the song and tap T (or the button) as each line starts" relationship="description">
            <Button appearance="primary" icon={<HandRight24Regular />} onClick={() => setSyncing(true)}>Tap to sync</Button>
          </Tooltip>
          <Tooltip content="Spread the lines evenly across the song" relationship="label">
            <Button icon={<Timer24Regular />} disabled={songLength <= 0} onClick={() => setLyrics(spread(lyrics.lines.map((l) => l.text), songLength))} />
          </Tooltip>
          <Tooltip content="Save as .lrc" relationship="label"><Button icon={<ArrowDownload24Regular />} onClick={download} /></Tooltip>
          <Tooltip content="Remove all lyrics" relationship="label"><Button icon={<Delete24Regular />} onClick={() => setLyrics(null)} /></Tooltip>
        </div>
      )}
      <div className="lyric-list" ref={listRef}>
        {lyrics.lines.map((line) => (
          <div key={line.id} data-line={line.id} className={`lyric-row${line.id === activeId ? ' active' : ''}`}>
            <div className="lyric-row-times">
              <TimeInput value={line.startTime} onCommit={(t) => updateLyricLine(line.id, { startTime: t, endTime: Math.max(t + 0.1, line.endTime) })} />
              <Tooltip content="Start this line at the playhead" relationship="label">
                <button className="mini" onClick={() => updateLyricLine(line.id, { startTime: player.time() })}><Timer24Regular fontSize={14} /></button>
              </Tooltip>
              <button className="mini seek" onClick={() => player.seek(line.startTime)} title="Jump here">▶</button>
            </div>
            <input className="lyric-text" value={line.text} onChange={(e) => updateLyricLine(line.id, { text: e.target.value })} />
            <div className="lyric-row-tools">
              <button className="mini" title="Insert line after" onClick={() => insertLyricLine(line.id)}><Add24Regular fontSize={14} /></button>
              <button className="mini" title="Delete line" onClick={() => removeLyricLine(line.id)}><Dismiss16Regular /></button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * Tap sync: playback runs from the first line; each tap stamps the next line's start (and the previous line's end).
 */
function TapSync({ lyrics, onExit }: { lyrics: LyricsData; onExit: () => void }) {
  const [index, setIndex] = useState(0);
  const playing = usePlaying();
  const indexRef = useRef(0);
  const linesRef = useRef(lyrics.lines.map((l) => ({ ...l })));

  const finish = (save: boolean) => {
    player.pause();
    if (save && indexRef.current > 0) {
      const lines = linesRef.current;
      const last = lines[indexRef.current - 1];
      if (last.endTime <= last.startTime) last.endTime = last.startTime + 4;
      useEditor.getState().setLyrics({ ...lyrics, lines });
      toast(`Synced ${indexRef.current} of ${lines.length} lines`);
    }
    onExit();
  };

  const tap = () => {
    const i = indexRef.current;
    const lines = linesRef.current;
    if (i >= lines.length) return;
    const t = player.time();
    lines[i] = { ...lines[i], startTime: t, endTime: Math.max(t + 0.1, lines[i + 1]?.startTime ?? t + 4) };
    if (i > 0) lines[i - 1] = { ...lines[i - 1], endTime: t };
    indexRef.current = i + 1;
    setIndex(i + 1);
    if (i + 1 >= lines.length) setTimeout(() => finish(true), 600);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 't' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); tap(); }
      if (e.key === 'Escape') { e.preventDefault(); finish(true); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const line = linesRef.current[index];
  return (
    <div className="tap-sync">
      {!playing && index === 0 ? (
        <>
          <p className="hint" style={{ margin: 0 }}>Press start, then tap <b>T</b> (or the big button) as each line begins. Esc to stop.</p>
          <div className="row" style={{ marginTop: 8 }}>
            <Button appearance="primary" onClick={() => { player.seek(0); player.play(); }}>Start from the beginning</Button>
            <Button appearance="subtle" onClick={() => finish(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          <div className="tap-next">{line ? <>Next: <b>{line.text || '(empty line)'}</b></> : 'Done!'}</div>
          <button className="tap-button" onClick={tap} disabled={!line}>TAP <span>(T)</span></button>
          <div className="row between">
            <span className="muted">{index} / {linesRef.current.length}</span>
            <Button size="small" onClick={() => finish(true)}>Stop & save</Button>
          </div>
        </>
      )}
    </div>
  );
}
