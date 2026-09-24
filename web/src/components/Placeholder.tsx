/** Stand-in pages for rail items whose stage has not landed yet. */
export default function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <main className="grid place-items-center" style={{ gridColumn: '2 / -1', color: 'var(--ink-muted)' }}>
      <div className="text-center max-w-md">
        <h2 className="font-black text-[24px]" style={{ color: 'var(--ink)' }}>{title}</h2>
        <p className="mt-2">{text}</p>
      </div>
    </main>
  );
}
