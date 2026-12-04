import { ReactNode, useRef, useState } from 'react'

export function Card({ title, note, noteSans, children, className = '', foot, bodyClass = '', id }: {
  title?: ReactNode; note?: ReactNode; noteSans?: boolean; children?: ReactNode; className?: string; foot?: ReactNode; bodyClass?: string; id?: string
}) {
  return (
    <section className={`card ${className}`} id={id}>
      {title !== undefined && (
        <header className="card-h">
          <h2>{title}</h2>
          {note !== undefined && <span className={`note${noteSans ? ' sans' : ''}`}>{note}</span>}
        </header>
      )}
      <div className={`card-b ${bodyClass}`}>{children}</div>
      {foot && <div className="card-f">{foot}</div>}
    </section>
  )
}

export function Band({ items }: { items: { k: ReactNode; v: ReactNode; sub?: ReactNode; tone?: string; text?: boolean; extra?: ReactNode }[] }) {
  return (
    <section className="band" style={{ ['--n' as any]: items.length }}>
      {items.map((it, i) => (
        <div key={i}>
          <span className="k">{it.k}</span>
          <span className={`big${it.text ? ' text' : ''} ${it.tone ? `t-${it.tone}` : ''}`}>{it.v}</span>
          {it.extra}
          {it.sub && <span className="sub">{it.sub}</span>}
        </div>
      ))}
    </section>
  )
}

export const Pill = ({ tone = 'grey', children, plain }: { tone?: string; children: ReactNode; plain?: boolean }) =>
  <span className={`pill ${tone}${plain ? ' plain' : ''}`}>{children}</span>

export function Bar({ value, max = 1, color = 'var(--text-2)', mark, thick }: { value: number; max?: number; color?: string; mark?: number; thick?: boolean }) {
  const w = Math.max(0, Math.min(100, (value / (max || 1)) * 100))
  return (
    <div className={`hbar${thick ? ' thick' : ''}`}>
      <i style={{ width: `${w}%`, background: color }} />
      {mark !== undefined && <span className="mark" style={{ left: `calc(${Math.min(100, (mark / (max || 1)) * 100)}% - 1px)` }} />}
    </div>
  )
}

export function BarRow({ label, value, max, display, color, mark, valueClass = '' }: {
  label: ReactNode; value: number; max: number; display: ReactNode; color?: string; mark?: number; valueClass?: string
}) {
  return (
    <div className="bar-row">
      <span className="lbl" title={typeof label === 'string' ? label : undefined}>{label}</span>
      <Bar value={value} max={max} color={color} mark={mark} thick />
      <span className={`val ${valueClass}`}>{display}</span>
    </div>
  )
}

export function Btn({ children, kind = '', busy, ...rest }: { children: ReactNode; kind?: string; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`btn ${kind}`} disabled={busy || rest.disabled} {...rest}>
      {busy && <span className="spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

export function Seg({ value, options, onChange, label }: { value: string; options: { v: string; l: ReactNode }[]; onChange: (v: string) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  )
}

export function Chips({ value, options, onChange, label }: { value: string; options: { v: string; l: string }[]; onChange: (v: string) => void; label: string }) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  )
}

export function Field({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return <div className="field"><label htmlFor={htmlFor}>{label}</label>{children}</div>
}

export function DropZone({ onFile, title = 'Drop a CSV here', sub = 'or pick a file. Header row required.', compact }: { onFile: (f: File) => void; title?: string; sub?: string; compact?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      className={`drop${over ? ' over' : ''}`}
      role="button" tabIndex={0}
      style={compact ? { padding: '16px 12px' } : undefined}
      onClick={() => ref.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click() } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f) }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" style={{ color: 'var(--dim)', marginBottom: 4 }}><path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" /></svg>
      <b>{title}</b>
      <span>{sub}</span>
      <input ref={ref} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
    </div>
  )
}

export function Skeleton({ h = 14, w = '100%' }: { h?: number; w?: number | string }) {
  return <div className="skel" style={{ height: h, width: w }} />
}

export function LoadingCard({ title, lines = 5, height }: { title: string; lines?: number; height?: number }) {
  return (
    <Card title={title} note="loading">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: height }}>
        {Array.from({ length: lines }).map((_, i) => <Skeleton key={i} h={12} w={`${90 - i * 9}%`} />)}
      </div>
    </Card>
  )
}

export function Bullets({ items }: { items: { b: string; t: string }[] }) {
  return <ul className="bullets">{items.map((x, i) => <li key={i}><b>{x.b}</b> {x.t}</li>)}</ul>
}

export function KV({ rows }: { rows: { k: ReactNode; v: ReactNode; tone?: string }[] }) {
  return (
    <dl className="kv" style={{ margin: 0 }}>
      {rows.map((r, i) => <div key={i}><dt>{r.k}</dt><dd className={r.tone ? `t-${r.tone}` : ''}>{r.v}</dd></div>)}
    </dl>
  )
}
