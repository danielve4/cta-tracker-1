import { describe, expect, it } from 'vitest';
import { CTAComprehensiveData } from '../trainResponse';
import { lineSequence } from './line-sequence';

const data = {
  lines: [],
  stations: {},
  lastUpdated: '',
  stopSequences: {
    'Green Line': {
      line: 'Green Line',
      stops: ['harlem', 'garfield', 'king', 'cottage', 'halsted', 'ashland63'],
      patterns: [
        { stops: ['harlem', 'garfield', 'king', 'cottage'], trips: 300 },
        { stops: ['harlem', 'garfield', 'halsted', 'ashland63'], trips: 290 }
      ]
    },
    'Red Line': { line: 'Red Line', stops: ['howard', 'roosevelt', '95th'] }
  }
} as unknown as CTAComprehensiveData;

describe('lineSequence', () => {
  it('takes the pattern that serves every station asked about', () => {
    expect(lineSequence(data, 'G', 'garfield', 'ashland63')).toEqual(['harlem', 'garfield', 'halsted', 'ashland63']);
    expect(lineSequence(data, 'G', 'harlem', 'king')).toEqual(['harlem', 'garfield', 'king', 'cottage']);
  });

  it('falls back to the merged list when no pattern serves them all', () => {
    expect(lineSequence(data, 'G', 'king', 'ashland63')).toEqual(data.stopSequences['Green Line'].stops);
    expect(lineSequence(data, 'G')).toEqual(data.stopSequences['Green Line'].stops);
  });

  it('works on data saved before lines had patterns', () => {
    expect(lineSequence(data, 'Red', 'howard', '95th')).toEqual(['howard', 'roosevelt', '95th']);
  });

  it('gives nothing for an unknown line or no data', () => {
    expect(lineSequence(data, 'Y', 'a')).toBeUndefined();
    expect(lineSequence(null, 'G')).toBeUndefined();
  });
});
