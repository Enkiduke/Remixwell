import { useEffect, useState } from 'react';
import { pauseFilmstrips } from '../render/filmstrip';
import { create } from 'zustand';
import { Button, ProgressBar } from '@fluentui/react-components';
import { ArrowExportUp24Regular, CheckmarkCircle24Filled, Folder24Regular, Open24Regular } from '@fluentui/react-icons';
import { exportVideo, type ExportProgress } from '../export/exportVideo';
import { useMastering } from '../mastering/controller';
import { desktop, type ExportQuality, type ProbeResult } from '../platform/desktop';
import { player } from '../player/player';
import { useEditor } from '../project/store';
import { formatTime, projectDuration } from '../project/timeline';
import { Chips } from './controls';

type ExportStatus =
  | { kind: 'idle' }
  | { kind: 'running'; progress: ExportProgress | null; outputPath: string; controller: AbortController }
  | { kind: 'done'; outputPath: string; size: number; seconds: number }
  | { kind: 'error'; message: string };

export const useExport = create<{ status: ExportStatus; probe: ProbeResult | null }>(() => ({ status: { kind: 'idle' }, probe: null }));

const RESOLUTIONS = [
  { value: '720', label: '720p' }, { value: '1080', label: '1080p' }, { value: '1440', label: '1440p' }, { value: '2160', label: '4K' },
] as const;
type Res = (typeof RESOLUTIONS)[number]['value'];

/** Output size for a target short side, keeping the project's shape; even numbers for the encoder. */
function outputSize(width: number, height: number, shortSide: number) {
  const k = shortSide / Math.min(width, height);
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

const mb = (bytes: number) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`);

export async function startExport(settings: { res: Res; fps: number; encoder: string; quality: ExportQuality }, outputPath?: string) {
  if (!desktop) return;
  const project = useEditor.getState().project;
  const target = outputPath ?? await desktop.export.choose(project.name || 'Remixwell video');
  if (!target) return;
  player.pause();
  const { width, height } = outputSize(project.settings.width, project.settings.height, Number(settings.res));
  const controller = new AbortController();
  useExport.setState({ status: { kind: 'running', progress: null, outputPath: target, controller } });
  const t0 = performance.now();
  pauseFilmstrips(true); // the timeline's thumbnails can wait; export gets the decoder
  try {
    const result = await exportVideo(project, { outputPath: target, width, height, fps: settings.fps, encoder: settings.encoder, quality: settings.quality }, (progress) => {
      const current = useExport.getState().status;
      if (current.kind === 'running') useExport.setState({ status: { ...current, progress: { ...progress, preview: progress.preview ?? current.progress?.preview } } });
    }, controller.signal);
    useExport.setState({ status: result ? { kind: 'done', outputPath: result.outputPath, size: result.size, seconds: (performance.now() - t0) / 1000 } : { kind: 'idle' } });
    return result;
  } catch (error) {
    useExport.setState({ status: { kind: 'error', message: (error as Error).message } });
    throw error;
  } finally {
    pauseFilmstrips(false);
  }
}

export function ExportPanel() {
  const project = useEditor((s) => s.project);
  const { status, probe } = useExport();
  const mastered = useMastering((s) => !!s.masteredBuffer && s.renderState.status === 'ready');
  const shortSide = Math.min(project.settings.width, project.settings.height);
  const [res, setRes] = useState<Res>(shortSide >= 2160 ? '2160' : shortSide >= 1440 ? '1440' : shortSide >= 1080 ? '1080' : '720');
  const [fps, setFps] = useState(project.settings.fps);
  const [encoder, setEncoder] = useState('x264');
  const [quality, setQuality] = useState<ExportQuality>('best');

  useEffect(() => {
    if (desktop && !probe) void desktop.export.probe().then((p) => useExport.setState({ probe: p }));
  }, [probe]);

  if (!desktop) {
    return <p className="hint">Video export runs in the Remixwell desktop app (it uses ffmpeg on your PC). Start it with <b>npm run app</b>.</p>;
  }
  const duration = projectDuration(project);
  const size = outputSize(project.settings.width, project.settings.height, Number(res));

  if (status.kind === 'running') {
    const p = status.progress;
    return (
      <div className="export-run">
        <div className="export-preview">{p?.preview ? <img src={p.preview} alt="" /> : <span className="muted">Preparing…</span>}</div>
        <ProgressBar value={p ? p.frame / p.totalFrames : undefined} thickness="large" />
        <div className="row between" style={{ margin: '8px 0' }}>
          <span>{p ? `${Math.round((p.frame / p.totalFrames) * 100)}%` : 'Starting…'}</span>
          <span className="muted">{p ? `${formatTime(p.remaining)} left · ${p.speed.toFixed(1)} fps` : ''}</span>
        </div>
        <div className="hint">{p ? `Frame ${p.frame} of ${p.totalFrames}` : ''} → {status.outputPath}</div>
        <Button onClick={() => status.controller.abort()}>Cancel</Button>
      </div>
    );
  }

  return (
    <>
      {status.kind === 'done' && (
        <div className="export-done">
          <CheckmarkCircle24Filled color="#7fd6ad" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600 }}>Export finished</div>
            <div className="muted" style={{ wordBreak: 'break-all' }}>{status.outputPath}</div>
            <div className="muted">{mb(status.size)} · took {formatTime(status.seconds)}</div>
            <div className="row" style={{ marginTop: 6 }}>
              <Button size="small" icon={<Open24Regular />} onClick={() => void desktop!.openPath(status.outputPath)}>Play</Button>
              <Button size="small" icon={<Folder24Regular />} onClick={() => void desktop!.reveal(status.outputPath)}>Show in folder</Button>
            </div>
          </div>
        </div>
      )}
      {status.kind === 'error' && <div className="export-error">{status.message}</div>}

      <Chips label="Resolution" value={res} options={[...RESOLUTIONS]} columns={4} onChange={setRes} />
      <div className="hint" style={{ marginTop: -4 }}>{size.width} × {size.height}</div>
      <Chips label="Frame rate" value={String(fps)} columns={4} onChange={(v) => setFps(Number(v))}
        options={['24', '25', '30', '60'].map((v) => ({ value: v, label: `${v} fps` }))} />
      <Chips label="Quality" value={quality} columns={3} onChange={setQuality}
        options={[{ value: 'best', label: 'Best' }, { value: 'high', label: 'High' }, { value: 'small', label: 'Smaller file' }]} />
      <div className="field">
        <span className="label">Encoder</span>
        {!probe ? <span className="muted">Checking your PC…</span> : !probe.ffmpeg ? (
          <div className="export-error">ffmpeg wasn't found. Install it (e.g. <b>winget install ffmpeg</b>) or put ffmpeg.exe in the app's ffmpeg folder.</div>
        ) : (
          <div className="encoder-list">
            {probe.encoders.map((e) => (
              <button key={e.id} className={`chip${encoder === e.id ? ' on' : ''}`} onClick={() => setEncoder(e.id)}>
                {e.label}{e.kind === 'gpu' && <span className="gpu-tag">GPU</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="export-summary">
        <div><span>Length</span><strong>{formatTime(duration)}</strong></div>
        <div><span>Audio</span><strong>{project.audio ? (mastered ? 'Mastered' : 'Original') : 'None'}</strong></div>
      </div>
      {project.audio && !mastered && <p className="hint">Tip: master the song in the Audio panel and the export will use the mastered version.</p>}
      <Button appearance="primary" size="large" icon={<ArrowExportUp24Regular />} style={{ width: '100%' }}
        disabled={!probe?.ffmpeg || duration <= 0}
        onClick={() => void startExport({ res, fps, encoder, quality }).catch(() => undefined)}>
        Export video
      </Button>
    </>
  );
}
