import { Button } from '@fluentui/react-components';
import { useEditor } from '../project/store';
import { formatTime } from '../project/timeline';

/** The song on the timeline. Mastering controls move in at build step 5. */
export function AudioPanel() {
  const song = useEditor((s) => s.project.assets.find((a) => a.id === s.project.audio?.assetId));
  const songs = useEditor((s) => s.project.assets.filter((a) => a.kind === 'audio'));
  const setAudio = useEditor((s) => s.setAudio);
  return (
    <>
      <div className="section-title">Song</div>
      {song ? (
        <div className="row between"><span>{song.name} <span className="muted">· {formatTime(song.duration)}</span></span><Button size="small" onClick={() => setAudio(null)}>Remove</Button></div>
      ) : songs.length ? (
        songs.map((a) => <div key={a.id} className="row between" style={{ margin: '6px 0' }}><span>{a.name}</span><Button size="small" appearance="primary" onClick={() => setAudio(a.id)}>Use</Button></div>)
      ) : (
        <p className="hint">Import a song in Media. It becomes the soundtrack and drives audio-reactive effects.</p>
      )}
      <div className="section-title">Mastering</div>
      <p className="hint">The mastering chain moves in next.</p>
    </>
  );
}
