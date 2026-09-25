import { describe, expect, it } from 'vitest';
import { activeMention, boldMentions, insertMention } from '../src/mentions.ts';

describe('activeMention', () => {
  it('detects an @token under the caret and ignores emails and finished tokens', () => {
    expect(activeMention('hey @Rev', 8)).toEqual({ start: 4, query: 'Rev' });
    expect(activeMention('hey @', 5)).toEqual({ start: 4, query: '' });
    expect(activeMention('hey @Rev done', 13)).toBeNull();
    expect(activeMention('hey @Rev done', 13, ['Reviewer'])).toBeNull();
    expect(activeMention('me@example', 10)).toBeNull();
    expect(activeMention('@Code Rev', 9, ['Code Reviewer'])).toEqual({ start: 0, query: 'Code Rev' });
    expect(activeMention('@Code Rev', 9)).toBeNull();
    expect(activeMention('@a\nb', 4)).toBeNull();
    // After punctuation, as the server counts it; not after a dot (an email-like word).
    expect(activeMention('(@Re', 4)).toEqual({ start: 1, query: 'Re' });
    expect(activeMention('a.@Re', 5)).toBeNull();
  });
});

describe('insertMention', () => {
  it('replaces the partial token with the full name and a trailing space', () => {
    expect(insertMention('hey @Rev', 4, 8, 'Reviewer')).toEqual({ text: 'hey @Reviewer ', caret: 14 });
    expect(insertMention('@Co and more', 0, 3, 'Code Reviewer')).toEqual({ text: '@Code Reviewer  and more', caret: 15 });
  });
});

describe('boldMentions', () => {
  it('wraps known @names in bold, longest name first, leaving unknown ones alone', () => {
    expect(boldMentions('hi @Code Reviewer and @Coder and @Nobody', ['Coder', 'Code Reviewer'])).toBe('hi **@Code Reviewer** and **@Coder** and @Nobody');
  });
  it('matches like the server: any case, slugs, after punctuation, not in code, URLs or emails', () => {
    const names = ['Code Reviewer', 'Bot'];
    expect(boldMentions('(@bot) and @code-reviewer', names)).toBe('(**@bot**) and **@code-reviewer**');
    expect(boldMentions('run `@Bot x` then\n```\n@Bot\n```\n@Bot', names)).toBe('run `@Bot x` then\n```\n@Bot\n```\n**@Bot**');
    expect(boldMentions('see https://x.io/@Bot and [a](https://y/@Bot) or me.@Bot', names)).toBe('see https://x.io/@Bot and [a](https://y/@Bot) or me.@Bot');
    expect(boldMentions('**@Bot** already', names)).toBe('**@Bot** already');
  });
});
