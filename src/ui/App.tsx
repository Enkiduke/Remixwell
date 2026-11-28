import { useEffect } from 'react';
import { player } from '../player/player';
import { assetFiles } from '../project/media';
import { useEditor } from '../project/store';
import { LeftRail } from './LeftRail';
import { SidePanel } from './SidePanel';
import { Preview } from './Preview';
import { Properties } from './Properties';
import { Timeline } from './Timeline';
import { TopBar } from './TopBar';
import { ToastHost } from './toast';
import { splitAtPlayhead } from './commands';

export function App() {
  const panelOpen = useEditor((s) => s.panelOpen);
  const audioAssetId = useEditor((s) => s.project.audio?.assetId ?? null);

  // Load the song into the transport whenever the audio track changes.
  useEffect(() => {
    void player.setAudioFile(audioAssetId ? assetFiles.get(audioAssetId) ?? null : null);
  }, [audioAssetId]);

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
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const editor = useEditor.getState();
      const ctrl = event.ctrlKey || event.metaKey;
      if (event.code === 'Space') { event.preventDefault(); player.toggle(); }
      else if (ctrl && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); editor.undo(); }
      else if (ctrl && (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey))) { event.preventDefault(); editor.redo(); }
      else if ((event.key === 'Delete' || event.key === 'Backspace') && editor.selectedClipId) { event.preventDefault(); editor.removeClip(editor.selectedClipId); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); player.step(event.shiftKey ? -10 : -1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); player.step(event.shiftKey ? 10 : 1); }
      else if (event.key === 'Home') player.seek(0);
      else if (event.key === 'End') player.seek(player.duration());
      else if (event.key.toLowerCase() === 's' && !ctrl) splitAtPlayhead();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
