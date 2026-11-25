import { describe, it, expect } from 'vitest';
import {
  runsToDraft, draftToRuns, paragraphsToRuns, parseLabelContent,
  runsToDelta, deltaToRuns, runsToPlainText, normalizeRuns,
} from '../../src/io/richText';
import type { TextRun } from '../../src/model/types';

describe('richText', () => {
  it('Al2O3 subscripts round-trip runs->draft->runs', () => {
    const runs: TextRun[] = [{ text: 'Al' }, { text: '2', sub: true }, { text: 'O' }, { text: '3', sub: true }];
    const json = runsToDraft(runs, 'abc12');
    const parsed = JSON.parse(json);
    expect(parsed.blocks[0].text).toBe('Al2O3');
    expect(parsed.blocks[0].inlineStyleRanges).toEqual([
      { offset: 2, length: 1, style: 'SUBSCRIPT' },
      { offset: 4, length: 1, style: 'SUBSCRIPT' },
    ]);
    expect(draftToRuns(json)).toEqual({ runs, key: 'abc12' });
  });

  it('draft from current Ketcher writer parses', () => {
    const json = '{"blocks":[{"key":"oee0kg","text":"10 wt.%","type":"unstyled","depth":0,"inlineStyleRanges":[{"offset":0,"length":2,"style":"BOLD"},{"offset":0,"length":7,"style":"fontsize-10"}],"entityRanges":[],"data":{}}],"entityMap":{}}';
    expect(draftToRuns(json)).toEqual({ runs: [{ text: '10', bold: true }, { text: ' wt.%' }], key: 'oee0kg' });
  });

  it('paragraphs format from sample 731 parses to "10% PtPd"', () => {
    const json = '{"paragraphs":[{"parts":[{"text":"10% PtPd"}],"indent":0}],"indent":0}';
    expect(paragraphsToRuns(json)).toEqual([{ text: '10% PtPd' }]);
    expect(parseLabelContent(json).runs).toEqual([{ text: '10% PtPd' }]);
  });

  it('paragraphs style flags map', () => {
    const json = '{"paragraphs":[{"parts":[{"text":"x"},{"text":"2","subscript":true,"bold":true}]}]}';
    expect(paragraphsToRuns(json)).toEqual([{ text: 'x' }, { text: '2', bold: true, sub: true }]);
  });

  it('delta with script:super maps to sup', () => {
    expect(deltaToRuns({ ops: [{ insert: 'm' }, { insert: '2', attributes: { script: 'super' } }] }))
      .toEqual([{ text: 'm' }, { text: '2', sup: true }]);
    expect(runsToDelta([{ text: 'a', bold: true }, { text: 'b', sub: true }])).toEqual({
      ops: [{ insert: 'a', attributes: { bold: true } }, { insert: 'b', attributes: { script: 'sub' } }],
    });
  });

  it('plain non-JSON content becomes one run', () => {
    expect(parseLabelContent('Pt#2 µ')).toEqual({ runs: [{ text: 'Pt#2 µ' }] });
    expect(runsToPlainText([{ text: 'a' }, { text: 'b', sub: true }])).toBe('ab');
  });

  it('multi-block content joined with space', () => {
    const json = '{"blocks":[{"key":"a","text":"foo","inlineStyleRanges":[]},{"key":"b","text":"bar","inlineStyleRanges":[{"offset":0,"length":3,"style":"ITALIC"}]}],"entityMap":{}}';
    expect(draftToRuns(json).runs).toEqual([{ text: 'foo ' }, { text: 'bar', italic: true }]);
  });

  it('newline in run text becomes space', () => {
    const parsed = JSON.parse(runsToDraft([{ text: 'a\nb' }], 'k'));
    expect(parsed.blocks[0].text).toBe('a b');
    expect(runsToDelta([{ text: 'a\nb' }]).ops[0].insert).toBe('a b');
  });

  it('overlapping draft ranges resolve per character', () => {
    const json = '{"blocks":[{"key":"a","text":"abcd","inlineStyleRanges":[{"offset":0,"length":3,"style":"BOLD"},{"offset":2,"length":2,"style":"ITALIC"}]}]}';
    expect(draftToRuns(json).runs).toEqual([
      { text: 'ab', bold: true }, { text: 'c', bold: true, italic: true }, { text: 'd', italic: true },
    ]);
  });

  it('normalizeRuns merges adjacent bold runs', () => {
    expect(normalizeRuns([{ text: 'a', bold: true }, { text: '', italic: true }, { text: 'b', bold: true }, { text: 'c' }]))
      .toEqual([{ text: 'ab', bold: true }, { text: 'c' }]);
  });

  it('astral chars keep UTF-16 offsets', () => {
    const runs: TextRun[] = [{ text: '😀', bold: true }, { text: 'x' }];
    const json = runsToDraft(runs, 'k');
    expect(JSON.parse(json).blocks[0].inlineStyleRanges[0]).toEqual({ offset: 0, length: 2, style: 'BOLD' });
    expect(draftToRuns(json).runs).toEqual(runs);
  });
});
