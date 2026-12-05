/** One file's diff with added and removed lines coloured. Only the hunks are shown, not git's header lines. */
export default function Diff({ chunk }: { chunk: string }) {
  const lines = chunk.split('\n');
  const start = lines.findIndex((l) => l.startsWith('@@'));
  const body = start < 0 ? lines.filter((l) => /^(Binary|new file|deleted file|rename)/.test(l)) : lines.slice(start);
  return (
    <pre className="chg-diff">
      {body.map((l, i) => (
        <div key={i} className={l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}>{l || ' '}</div>
      ))}
    </pre>
  );
}
