import type { ReactNode } from 'react';
import { ImageMultiple24Regular, MusicNote224Regular, SlideTransition24Regular, Sparkle24Regular, TextT24Regular, ArrowExportUp24Regular } from '@fluentui/react-icons';
import { useEditor, type PanelId } from '../project/store';

const ITEMS: Array<{ id: PanelId; label: string; icon: ReactNode }> = [
  { id: 'media', label: 'Media', icon: <ImageMultiple24Regular /> },
  { id: 'effects', label: 'Effects', icon: <Sparkle24Regular /> },
  { id: 'transitions', label: 'Transitions', icon: <SlideTransition24Regular /> },
  { id: 'text', label: 'Lyrics', icon: <TextT24Regular /> },
  { id: 'audio', label: 'Audio', icon: <MusicNote224Regular /> },
  { id: 'export', label: 'Export', icon: <ArrowExportUp24Regular /> },
];

export function LeftRail() {
  const panel = useEditor((s) => s.panel);
  const panelOpen = useEditor((s) => s.panelOpen);
  const { setPanel, setPanelOpen } = useEditor.getState();
  return (
    <nav className="rail">
      {ITEMS.map((item) => (
        <button
          key={item.id}
          className={panelOpen && panel === item.id ? 'active' : ''}
          onClick={() => {
            if (panelOpen && panel === item.id) setPanelOpen(false);
            else setPanel(item.id);
          }}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </nav>
  );
}
