import type { ReactNode } from 'react';

export function ScoreRing({ value, label, tone }: { value: number; label: string; tone: 'gold' | 'teal' | 'paper' }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const color = tone === 'gold' ? '#e2b15a' : tone === 'teal' ? '#8fbfa8' : '#f4f0e4';
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-line bg-panel px-4 py-3 shadow-inset">
      <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden>
        <circle cx="56" cy="56" r={r} fill="none" stroke="#2a2e24" strokeWidth="8" />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(Math.max(0, Math.min(100, value)) / 100) * c} ${c}`}
          transform="rotate(-90 56 56)"
        />
        <text x="56" y="60" textAnchor="middle" fill="#f4f0e4" fontFamily="Fraunces, Georgia, serif" fontSize="26">
          {value}
        </text>
      </svg>
      <div>
        <div className="font-display text-lg text-paper">{label}</div>
        <div className="text-sm text-mute">out of 100</div>
      </div>
    </div>
  );
}

export function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-mute">No issues in this audit.</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[110px_1fr_28px] items-center gap-3 text-sm">
          <span className="text-mute">{row.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-panel2">
            <span className="block h-full rounded-full bg-gold" style={{ width: `${(row.value / max) * 100}%` }} />
          </span>
          <span className="text-right text-paper">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Pill({ children, tone = 'mute' }: { children: string; tone?: 'mute' | 'gold' | 'teal' | 'coral' }) {
  const cls = tone === 'gold' ? 'text-gold border-gold/40' : tone === 'teal' ? 'text-teal border-teal/40' : tone === 'coral' ? 'text-coral border-coral/40' : 'text-mute border-line';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs uppercase tracking-wide ${cls}`}>{children}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-mute">{label}</span>
      {children}
    </label>
  );
}

export const inputClass = 'w-full rounded-xl border border-line bg-ink px-3 py-2 text-paper outline-none ring-gold/40 focus:ring-2';

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-10">
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="mt-2 max-w-xl text-mute">{body}</p>
    </div>
  );
}
