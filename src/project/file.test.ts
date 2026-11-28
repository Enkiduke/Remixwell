import { describe, expect, it } from 'vitest';
import { parseProjectFile, serializeProject } from './file';
import { emptyProject } from './store';
import { DEFAULT_TRANSFORM, type Project } from './types';

describe('project files', () => {
  it('round-trips a project without embedding media URLs', () => {
    const project: Project = {
      ...emptyProject(),
      name: 'Song video',
      assets: [{ id: 'a', name: 'p.jpg', kind: 'image', url: 'blob:x', path: 'C:\media\p.jpg', width: 10, height: 10, duration: 0 }],
      clips: [{ id: 'c', assetId: 'a', duration: 4, inPoint: 0, transform: DEFAULT_TRANSFORM, effects: [{ id: 'e', type: 'vignette', enabled: true, params: { amount: 0.5 } }], transitionIn: undefined }],
      lyrics: { lines: [{ id: 0, startTime: 1, endTime: 2, text: 'hi' }] },
    };
    const json = serializeProject(project);
    expect(json).not.toContain('blob:x');
    const { project: back } = parseProjectFile(json);
    expect(back.name).toBe('Song video');
    expect(back.assets[0]).toMatchObject({ path: 'C:\media\p.jpg', url: '' });
    expect(back.clips[0].effects[0].params.amount).toBe(0.5);
    expect(back.lyrics?.lines[0].text).toBe('hi');
  });

  it('rejects files that are not projects', () => {
    expect(() => parseProjectFile('{"hello":1}')).toThrow(/not a Remixwell project/);
    expect(() => parseProjectFile('nope')).toThrow(/not a Remixwell project/);
  });
});
