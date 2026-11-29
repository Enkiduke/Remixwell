import { useEffect } from 'react';
import { player } from '../player/player';
import { assetFiles } from '../project/media';
import { songLoaded } from '../mastering/controller';
import { DEFAULT_IMPORTED_GOOGLE_FONTS, ensureCanvasFont, loadGoogleFont } from '../fonts/googleFonts';
import { useEditor } from '../project/store';
import { LeftRail } from './LeftRail';
import { SidePanel } from './SidePanel';
import { Preview } from './Preview';
import { Properties } from './Properties';
import { Timeline } from './Timeline';
import { TopBar } from './TopBar';
import { ToastHost } from './toast';
import { copySelection, deleteSelection, toggleMuteSelection, duplicateSelection, pasteAtPlayhead, splitAtPlayhead } from './commands';
import { cmdOpen, cmdSave } from './fileCommands';

export function App() {
  const panelOpen = useEditor((s) => s.panelOpen);
  const audioAssetId = useEditor((s) => s.project.audio?.assetId ?? null);
  const audioUrl = useEditor((s) => s.project.assets.find((a) => a.id === s.project.audio?.assetId)?.url ?? null);

  // Load the song into the transport whenever the audio track changes (or its file is relinked).
  useEffect(() => {
    void player.setAudioFile(audioAssetId ? assetFiles.get(audioAssetId) ?? null : null)
      .then(() => songLoaded(audioAssetId ? player.audio.originalAudioBuffer : null));
  }, [audioAssetId, audioUrl]);

  // Load the lyric font when it changes; the canvas can only draw it once the browser has it.
  const fontFamily = useEditor((s) => s.project.lyricStyle.typography.fontFamily);
  const fontWeight = useEditor((s) => s.project.lyricStyle.typography.fontWeight);
  useEffect(() => {
    const font = [...DEFAULT_IMPORTED_GOOGLE_FONTS, ...useEditor.getState().project.fonts].find((f) => f.family === fontFamily);
    if (font) loadGoogleFont(font);
    void ensureCanvasFont(fontFamily, fontWeight).then(() => player.redraw());
  }, [fontFamily, fontWeight]);

  useKeyboardShortcuts();

  return (
    <div className={`app${panelOpen ? '' : ' panel-collapsed'}`}>
      <TopBar />
      <LeftRail />
      {panelOpen && <SidePanel />}
      <div className="main">
        <Preview />
        <Timeline />
      </div>
      <Properties />
      <ToastHost />
    </div>
  );
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCtrl = event.ctrlKey || event.metaKey;
      if (isCtrl && event.key.toLowerCase() === 's') { event.preventDefault(); void cmdSave(event.shiftKey); return; }
      if (isCtrl && event.key.toLowerCase() === 'o') { event.preventDefault(); void cmdOpen(); return; }
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const editor = useEditor.getState();
      const ctrl = event.ctrlKey || event.metaKey;
      if (event.code === 'Space') { event.preventDefault(); player.toggle(); }
      else if (ctrl && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); editor.undo(); }
      else if (ctrl && (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey))) { event.preventDefault(); editor.redo(); }
      else if (ctrl && event.key.toLowerCase() === 'c' && !event.shiftKey && !window.getSelection()?.toString()) { if (copySelection()) event.preventDefault(); }
      else if (ctrl && event.key.toLowerCase() === 'v' && !event.shiftKey) { if (pasteAtPlayhead()) event.preventDefault(); }
      else if (ctrl && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelection(); }
      else if ((event.key === 'Delete' || event.key === 'Backspace') && editor.selectedClipIds.length) { event.preventDefault(); deleteSelection(); }
      else if (ctrl && event.key.toLowerCase() === 'a' && !event.shiftKey && editor.project.clips.length) { event.preventDefault(); editor.setSelection(editor.project.clips.map((c) => c.id)); }
      else if (event.key === 'Escape' && editor.selectedClipIds.length) editor.selectClip(null);
      else if (event.key === 'ArrowLeft') { event.preventDefault(); player.step(event.shiftKey ? -10 : -1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); player.step(event.shiftKey ? 10 : 1); }
      else if (event.key === 'Home') player.seek(0);
      else if (event.key === 'End') player.seek(player.duration());
      else if (event.key.toLowerCase() === 's' && !ctrl) splitAtPlayhead();
      else if (event.key.toLowerCase() === 'm' && !ctrl) toggleMuteSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
