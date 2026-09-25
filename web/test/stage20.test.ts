import { describe, expect, it } from 'vitest';
import type { MessageBlock } from 'shared';
import { agentFiles, fileKind, formatBytes, localFileUrl, parseCsv } from '../src/files.ts';
import { imagePaths } from '../src/format.ts';

describe('files an agent made', () => {
  it('takes Write/Edit paths and paths named in the reply, skips images, URLs and repeats', () => {
    const blocks: MessageBlock[] = [
      { type: 'tool_use', id: '1', name: 'Write', input: { file_path: '/p/docs/report.md', content: '# x' } },
      { type: 'tool_use', id: '2', name: 'Edit', input: { file_path: 'src/app.ts' } },
      { type: 'tool_use', id: '3', name: 'Read', input: { file_path: '/p/README.md' } },
      { type: 'tool_use', id: '4', name: 'Write', input: { file_path: '/p/shot.png' } },
      { type: 'text', text: 'Wrote `docs/report.md` and out/index.html, see https://example.com/a.html and ../secret.md. Also /p/docs/report.md.' },
    ];
    expect(agentFiles(blocks, '/p')).toEqual([
      { path: '/p/docs/report.md', written: true },
      { path: '/p/src/app.ts', written: true },
      { path: '/p/out/index.html', written: false },
    ]);
    expect(agentFiles([{ type: 'text', text: 'see notes.md' }], null)).toEqual([]);
  });

  it('knows the viewer kinds', () => {
    expect(['a.md', 'b.HTML', 'c.pdf', 'd.tsv', 'e.json', 'f.tsx', 'g.log', 'h.png', 'i.zip', 'Makefile'].map(fileKind))
      .toEqual(['markdown', 'html', 'pdf', 'csv', 'json', 'code', 'text', 'image', 'other', 'other']);
  });

  it('formats sizes and builds file URLs', () => {
    expect([812, 4300, 20_000, 3_500_000].map(formatBytes)).toEqual(['812 B', '4.2 KB', '20 KB', '3.3 MB']);
    expect(localFileUrl('c1', '/a b/x.md', true)).toBe('/api/local-file?conv=c1&path=%2Fa%20b%2Fx.md&download=1');
  });

  it('parses CSV with quotes, doubled quotes and newlines in fields', () => {
    expect(parseCsv('name,note\r\n"Smith, J","said ""hi""\nthen left"\nx,\n')).toEqual([['name', 'note'], ['Smith, J', 'said "hi"\nthen left'], ['x', '']]);
    expect(parseCsv('a\tb\n1\t2', '\t')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('screenshots', () => {
  it('shows images a tool returned, with the other images', () => {
    const blocks: MessageBlock[] = [
      { type: 'tool_result', toolUseId: 't', content: 'Screenshot of http://localhost:5173/', isError: false, images: ['/data/screenshots/1.png'] },
      { type: 'text', text: 'Looks right: see mock.png' },
    ];
    expect(imagePaths(blocks, '/p')).toEqual(['/data/screenshots/1.png', '/p/mock.png']);
  });
});

describe('browser tool rows', () => {
  it('reads like the built-in tools', async () => {
    const { summarizeCalls } = await import('../src/format.ts');
    const call = (name: string) => ({ use: { type: 'tool_use' as const, id: name, name, input: {} } });
    expect(summarizeCalls([call('mcp__browser__dev_server'), call('mcp__browser__open'), call('mcp__browser__screenshot'), call('mcp__browser__screenshot')]))
      .toBe('Started 1 dev server, opened 1 page, took 2 screenshots');
  });
});
