import { describe, expect, it } from 'vitest';
import { exportLRC, parseLRC } from './lrc';

describe('LRC section parsing', () => {
  it('captures named section markers and their timed boundaries', () => {
    const result = parseLRC('[ti:Demo]\n[Intro]\n[00:02.00]Opening\n[Verse 1]\n[00:10.00]First verse\n[Chorus]\n[00:20.00]Hook\n[00:30.00]End');
    expect(result.sections?.map((section) => [section.label, section.startTime, section.endTime])).toEqual([
      ['Intro', 2, 10], ['Verse 1', 10, 20], ['Chorus', 20, 35],
    ]);
    expect(exportLRC(result)).toContain('[Chorus]\n[00:20.00]Hook');
  });
});
