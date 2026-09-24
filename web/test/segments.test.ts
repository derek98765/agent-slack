import { describe, expect, it } from 'vitest';
import { liveSegments, splitParagraphs } from '../src/segments.ts';

describe('splitParagraphs', () => {
  it('splits on blank lines and trims', () => {
    expect(splitParagraphs('One.\n\nTwo\nstill two.\n\n\nThree.\n')).toEqual(['One.', 'Two\nstill two.', 'Three.']);
    expect(splitParagraphs('')).toEqual([]);
    expect(splitParagraphs('\n\n  \n')).toEqual([]);
  });

  it('keeps a fenced code block whole across blank lines, including ~~~ and longer fences', () => {
    const code = '```ts\nconst a = 1;\n\nconst b = 2;\n```';
    expect(splitParagraphs(`Look:\n\n${code}\n\nDone.`)).toEqual(['Look:', code, 'Done.']);
    const tilde = '~~~\nx\n\n```\nnot a close\n~~~';
    expect(splitParagraphs(`${tilde}\n\nafter`)).toEqual([tilde, 'after']);
    const long = '````\n```\n\ninner\n```\n````';
    expect(splitParagraphs(`${long}\n\nafter`)).toEqual([long, 'after']);
  });

  it('keeps an unclosed fence (still streaming) in one bubble', () => {
    expect(splitParagraphs('Intro\n\n```\na\n\nb')).toEqual(['Intro', '```\na\n\nb']);
  });

  it('keeps a loose list and its indented continuations whole, then splits after it', () => {
    const list = '- one\n\n- two\n\n  more about two\n\n1. three';
    expect(splitParagraphs(`${list}\n\nAfter the list.`)).toEqual([list, 'After the list.']);
    expect(splitParagraphs('Steps:\n- a\n- b\n\n- c\n\nEnd')).toEqual(['Steps:\n- a\n- b\n\n- c', 'End']);
  });

  it('does not treat a paragraph followed by a list as one bubble', () => {
    expect(splitParagraphs('Here is why.\n\n- a\n- b')).toEqual(['Here is why.', '- a\n- b']);
  });

  it('keeps a table whole', () => {
    const table = '| a | b |\n|---|---|\n| 1 | 2 |';
    expect(splitParagraphs(`Results:\n\n${table}\n\nNice.`)).toEqual(['Results:', table, 'Nice.']);
  });

  it('attaches a heading (or a run of headings) to the block under it', () => {
    expect(splitParagraphs('# Plan\n\nDo it.\n\nThen rest.')).toEqual(['# Plan\n\nDo it.', 'Then rest.']);
    expect(splitParagraphs('# A\n\n## B\n\n```\nx\n```')).toEqual(['# A\n\n## B\n\n```\nx\n```']);
    expect(splitParagraphs('Hash#tag is not a heading\n\nnext')).toEqual(['Hash#tag is not a heading', 'next']);
  });
});

describe('liveSegments', () => {
  it('shows nothing until a following line is complete', () => {
    expect(liveSegments('Hello there')).toEqual([]);
    expect(liveSegments('Hello there.\n\n')).toEqual([]);
    expect(liveSegments('Hello there.\n\nNe')).toEqual([]);
    expect(liveSegments('Hello there.\n\nNext line\n')).toEqual(['Hello there.']);
  });

  it('never reveals a bubble that the finished reply would draw differently', () => {
    const docs = [
      'Intro.\n\n# Heading\n\nBody under heading.\n\n```js\nlet x;\n\nx = 1;\n```\n\n- a\n\n- b\n\n  cont\n\nOutro.',
      '1. a\n\n1. b\n\n10. c\n\nDone.\n\n| h |\n|---|\n| v |\n\nEnd',
      'Plain.\n\n~~~\n```\n\n~~~\n\nMore.',
    ];
    for (const doc of docs) {
      const final = splitParagraphs(doc);
      for (let i = 0; i <= doc.length; i++) {
        const live = liveSegments(doc.slice(0, i));
        expect(live, `prefix ${i} of ${JSON.stringify(doc)}`).toEqual(final.slice(0, live.length));
      }
    }
  });
});
