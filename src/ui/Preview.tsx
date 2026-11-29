import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Tooltip } from '@fluentui/react-components';
import { FullScreenMaximize24Regular, Next24Regular, Pause24Filled, Play24Filled, Previous24Regular, ImageMultiple24Regular } from '@fluentui/react-icons';
import { player, usePlayhead, usePlaying } from '../player/player';
import { useEditor } from '../project/store';
import { formatTime, projectDuration } from '../project/timeline';
import { Compositor } from '../render/Compositor';
import { importAndAdd } from './SidePanel';
import { toast } from './toast';

export function Preview() {
  const viewRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const compositorRef = useRef<Compositor | null>(null);
  const settings = useEditor((s) => s.project.settings);
  const empty = useEditor((s) => s.project.clips.length === 0);
  const [box, setBox] = useState({ w: 640, h: 360 });

  // One compositor for the lifetime of the preview.
  useEffect(() => {
    // A fresh canvas per mount: a disposed WebGL context can't be reused (React StrictMode mounts twice in dev).
    const canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    hostRef.current!.appendChild(canvas);
    let compositor: Compositor;
    try {
      compositor = new Compositor(canvas);
    } catch (error) {
      toast(String((error as Error).message));
      return;
    }
    compositorRef.current = compositor;
    compositor.audioOutput = () => player.audio.clipOutput();
    compositor.setProject(useEditor.getState().project);
    player.attach(compositor, () => {
      const { lyrics, lyricStyle } = useEditor.getState().project;
      return { lyrics, lyricStyle, features: player.features };
    });
    const unsubscribe = useEditor.subscribe((state, prev) => {
      if (state.project !== prev.project) {
        compositor.setProject(state.project);
        player.redraw();
      }
    });
    return () => {
      unsubscribe();
      player.attach(null, () => ({}));
      compositor.dispose();
      compositorRef.current = null;
      canvas.remove();
    };
  }, []);

  // Fit the canvas to the stage at the project's aspect ratio.
  useLayoutEffect(() => {
    const view = viewRef.current!;
    const measure = () => {
      const rect = view.getBoundingClientRect();
      const availW = Math.max(100, rect.width - 32);
      const availH = Math.max(100, rect.height - 16);
      const aspect = settings.width / settings.height;
      const w = Math.min(availW, availH * aspect);
      setBox({ w: Math.floor(w), h: Math.floor(w / aspect) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, [settings.width, settings.height]);

  // Render at display resolution (sharp on high-DPI screens) but never above the project resolution.
  useEffect(() => {
    const compositor = compositorRef.current;
    if (!compositor) return;
    const scale = Math.min(window.devicePixelRatio || 1, settings.width / box.w);
    compositor.resize(box.w * scale, box.h * scale);
    player.redraw();
  }, [box, settings.width]);

  return (
    <section className="card stage">
      <div
        className="stage-view" ref={viewRef}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void importAndAdd(Array.from(e.dataTransfer.files), true); } }}
      >
        <div ref={hostRef} style={{ width: box.w, height: box.h }} />
        {empty && (
          <div className="stage-empty">
            <ImageMultiple24Regular fontSize={40} />
            <div>Drop a photo or video here to start</div>
          </div>
        )}
      </div>
      <Transport />
    </section>
  );
}

function Transport() {
  const playing = usePlaying();
  const time = usePlayhead();
  const duration = useEditor((s) => projectDuration(s.project));
  return (
    <div className="transport">
      <Tooltip content="Back to start (Home)" relationship="label"><Button appearance="subtle" icon={<Previous24Regular />} onClick={() => player.seek(0)} /></Tooltip>
      <Tooltip content="Back 5 seconds" relationship="label"><Button appearance="subtle" onClick={() => player.seek(player.time() - 5)}>-5s</Button></Tooltip>
      <button className="play-btn" onClick={() => player.toggle()} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <Pause24Filled /> : <Play24Filled />}
      </button>
      <Tooltip content="Forward 5 seconds" relationship="label"><Button appearance="subtle" onClick={() => player.seek(player.time() + 5)}>+5s</Button></Tooltip>
      <Tooltip content="Go to end (End)" relationship="label"><Button appearance="subtle" icon={<Next24Regular />} onClick={() => player.seek(duration)} /></Tooltip>
      <span className="time">{formatTime(time, true)} <span className="total">/ {formatTime(duration, true)}</span></span>
      <div className="right">
        <Tooltip content="Full screen" relationship="label">
          <Button appearance="subtle" icon={<FullScreenMaximize24Regular />} onClick={() => void document.querySelector('.stage-canvas')?.requestFullscreen()} />
        </Tooltip>
      </div>
    </div>
  );
}
