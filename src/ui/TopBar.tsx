import { Button, Menu, MenuDivider, MenuItem, MenuItemRadio, MenuList, MenuPopover, MenuTrigger, Tooltip } from '@fluentui/react-components';
import { ArrowExportUp24Regular, ArrowRedo24Regular, ArrowUndo24Regular, ArrowMaximize24Regular, Navigation24Regular } from '@fluentui/react-icons';
import { useEffect } from 'react';
import { desktop } from '../platform/desktop';
import { cmdNew, cmdOpen, cmdSave } from './fileCommands';
import { selectDirty, useEditor } from '../project/store';

const SIZES: Array<{ id: string; label: string; w: number; h: number }> = [
  { id: '16:9', label: '16:9  Widescreen (1920×1080)', w: 1920, h: 1080 },
  { id: '16:9-4k', label: '16:9  4K (3840×2160)', w: 3840, h: 2160 },
  { id: '9:16', label: '9:16  Vertical (1080×1920)', w: 1080, h: 1920 },
  { id: '1:1', label: '1:1  Square (1080×1080)', w: 1080, h: 1080 },
  { id: '4:5', label: '4:5  Portrait (1080×1350)', w: 1080, h: 1350 },
];

export function TopBar() {
  const name = useEditor((s) => s.project.name);
  const settings = useEditor((s) => s.project.settings);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const { rename, undo, redo, setResolution, setPanel } = useEditor.getState();
  const dirty = useEditor(selectDirty);
  useEffect(() => { document.title = `${name || 'Untitled video'}${dirty ? ' •' : ''} – Remixwell`; }, [name, dirty]);
  const current = SIZES.find((s) => s.w === settings.width && s.h === settings.height)?.id ?? '';

  return (
    <header className="topbar">
      <div className="brand"><div className="brand-mark" />Remixwell</div>
      <Menu>
        <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<Navigation24Regular />}>File</Button></MenuTrigger>
        <MenuPopover>
          <MenuList>
            <MenuItem secondaryContent="" onClick={cmdNew}>New project</MenuItem>
            <MenuItem secondaryContent="Ctrl+O" disabled={!desktop} onClick={() => void cmdOpen()}>Open…</MenuItem>
            <MenuDivider />
            <MenuItem secondaryContent="Ctrl+S" onClick={() => void cmdSave()}>Save</MenuItem>
            <MenuItem secondaryContent="Ctrl+Shift+S" onClick={() => void cmdSave(true)}>Save as…</MenuItem>
            <MenuDivider />
            <MenuItem secondaryContent="" onClick={() => setPanel('export')}>Export video…</MenuItem>
          </MenuList>
        </MenuPopover>
      </Menu>
      <input className="title-input" value={name} onChange={(e) => rename(e.target.value)} aria-label="Project name" />
      {dirty && <span className="dirty-dot" title="Unsaved changes" />}
      <Tooltip content="Undo (Ctrl+Z)" relationship="label"><Button appearance="subtle" icon={<ArrowUndo24Regular />} disabled={!canUndo} onClick={undo} /></Tooltip>
      <Tooltip content="Redo (Ctrl+Y)" relationship="label"><Button appearance="subtle" icon={<ArrowRedo24Regular />} disabled={!canRedo} onClick={redo} /></Tooltip>
      <div className="spacer" />
      <Menu checkedValues={{ size: [current] }} onCheckedValueChange={(_, data) => {
        const size = SIZES.find((s) => s.id === data.checkedItems[0]);
        if (size) setResolution(size.w, size.h);
      }}>
        <MenuTrigger disableButtonEnhancement>
          <Button appearance="subtle" icon={<ArrowMaximize24Regular />}>{settings.width}×{settings.height}</Button>
        </MenuTrigger>
        <MenuPopover>
          <MenuList>
            {SIZES.map((s) => <MenuItemRadio key={s.id} name="size" value={s.id}>{s.label}</MenuItemRadio>)}
          </MenuList>
        </MenuPopover>
      </Menu>
      <Button appearance="primary" icon={<ArrowExportUp24Regular />} onClick={() => setPanel('export')}>Export</Button>
      <div className="window-controls-space" />
    </header>
  );
}
