import { useId } from 'react'
import type { Obj } from '../api'
import { dot } from '../format'


/** Chart colours come from the CSS tokens in styles.css, so a theme change restyles the charts too. */
const VARS = { accent: '--accent', amber: '--amber', green: '--green', blue: '--blue', red: '--red', text: '--text', dim: '--dim', faint: '--faint', bg: '--bg', raise: '--raise', line: '--line', line2: '--line-2', line3: '--line-3', panel2: '--panel-2' }
type Palette = Record<keyof typeof VARS, string>
let C: Palette = Object.fromEntries(Object.keys(VARS).map((k) => [k, '#888'])) as Palette
export function readPalette() {
  if (typeof document === 'undefined') return
  const cs = getComputedStyle(document.documentElement)
  C = Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, cs.getPropertyValue(v).trim() || '#888'])) as Palette
}
readPalette()

const W = 400, H = 260, L = 36, R = 14, T = 16, B = 30
const px = (x: number) => L + x * (W - L - R)
const py = (y: number, lo = 0, hi = 1) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B)

function Grid({ yTicks = [0, 0.5, 1], xTicks = [0, 0.25, 0.5, 0.75, 1], lo = 0, hi = 1, xFmt = (v: number) => dot(v, 2).replace(/0$/, '') }: { yTicks?: number[]; xTicks?: number[]; lo?: number; hi?: number; xFmt?: (v: number) => string }) {
  const pid = useId().replace(/:/g, '')
  return (
    <g>
      <defs>
        <pattern id={`g${pid}`} width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill={C.line} /></pattern>
      </defs>
      <rect x={L} y={T} width={W - L - R} height={H - T - B} fill={`url(#g${pid})`} />
      {yTicks.map((t) => <line key={`y${t}`} x1={L} x2={W - R} y1={py(t, lo, hi)} y2={py(t, lo, hi)} stroke={C.raise} />)}
      {xTicks.map((t) => <line key={`x${t}`} y1={T} y2={H - B} x1={px(t)} x2={px(t)} stroke={C.raise} />)}
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke={C.line2} />
      <line x1={L} x2={L} y1={T} y2={H - B} stroke={C.line2} />
      <g fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.faint}>
        {yTicks.map((t) => <text key={`yl${t}`} x={L - 8} y={py(t, lo, hi) + 3} textAnchor="end">{t === 0 ? '0' : dot(t, 2).replace(/0$/, '')}</text>)}
        {xTicks.map((t) => <text key={`xl${t}`} x={px(t)} y={H - B + 16} textAnchor="middle">{t === 0 ? '0' : t === 1 ? '1' : xFmt(t)}</text>)}
      </g>
    </g>
  )
}

export function RocChart({ points, op, auc, compare, compareLabel }: { points: Obj[]; op?: Obj; auc?: number; compare?: Obj[]; compareLabel?: string }) {
  const gid = useId().replace(/:/g, '')
  const path = (pts: Obj[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.fpr).toFixed(1)} ${py(p.tpr).toFixed(1)}`).join(' ')
  const d = path(points)
  const opx = op?.fpr != null ? px(op.fpr) : null
  const opy = op?.tpr != null ? py(op.tpr) : null
  const labelLeft = opx !== null && opx > W * 0.6
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`ROC curve, AUC ${auc ?? ''}`}>
      <defs>
        <linearGradient id={`a${gid}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={C.accent} stopOpacity=".28" /><stop offset="1" stopColor={C.accent} stopOpacity=".04" /></linearGradient>
      </defs>
      <Grid />
      <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} stroke={C.line3} strokeDasharray="3 4" />
      <path d={`${d} L${px(1)} ${py(0)} L${px(0)} ${py(0)} Z`} fill={`url(#a${gid})`} />
      {compare && <path d={path(compare)} fill="none" stroke={C.dim} strokeWidth="1.3" strokeDasharray="4 3" />}
      <path d={d} fill="none" stroke={C.accent} strokeWidth="2" strokeLinejoin="round" />
      {opx !== null && opy !== null && (
        <g>
          <circle cx={opx} cy={opy} r="5" fill={C.bg} stroke={C.text} strokeWidth="1.6" />
          <g transform={`translate(${labelLeft ? opx - 128 : opx + 10}, ${Math.min(opy + 8, H - B - 26)})`}>
            <rect width="118" height="22" rx="4" fill={C.panel2} stroke={C.line2} />
            <text x="9" y="15" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.text}>t={op!.threshold.toFixed(2)} TPR {dot(op!.tpr, 2)} FPR {dot(op!.fpr, 2)}</text>
          </g>
        </g>
      )}
      {compare && compareLabel && (
        <g fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.dim}>
          <line x1={W - R - 118} x2={W - R - 100} y1={py(0.1)} y2={py(0.1)} stroke={C.accent} strokeWidth="2" />
          <text x={W - R - 95} y={py(0.1) + 3}>current</text>
          <line x1={W - R - 118} x2={W - R - 100} y1={py(0.1) + 14} y2={py(0.1) + 14} stroke={C.dim} strokeDasharray="4 3" />
          <text x={W - R - 95} y={py(0.1) + 17}>{compareLabel}</text>
        </g>
      )}
    </svg>
  )
}

function smooth(pts: [number, number][]) {
  if (pts.length < 2) return ''
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += ` C${c1x.toFixed(1)} ${Math.min(H - B, c1y).toFixed(1)} ${c2x.toFixed(1)} ${Math.min(H - B, c2y).toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return d
}

export function ScoreChart({ dist, threshold }: { dist: Obj; threshold: number }) {
  const edges: number[] = dist.edges
  const mids = edges.slice(0, -1).map((e, i) => (e + edges[i + 1]) / 2)
  const max = Math.max(...dist.repaid, ...dist.defaulted, 0.01) * 1.12
  const line = (vals: number[]) => smooth([[px(0), py(0)], ...mids.map((m, i) => [px(m), py(vals[i] / max)] as [number, number]), [px(1), py(0)]])
  const area = (vals: number[]) => `${line(vals)} L${px(1)} ${py(0)} L${px(0)} ${py(0)} Z`
  const kx = dist.ks_at != null ? px(dist.ks_at) : null
  const tx = px(threshold)
  const close = kx !== null && Math.abs(kx - tx) < 70
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Score distributions by outcome, KS ${dist.ks} at ${dist.ks_at}`}>
      <Grid yTicks={[0]} />
      <path d={area(dist.repaid)} fill={C.blue} fillOpacity=".2" />
      <path d={line(dist.repaid)} fill="none" stroke={C.blue} strokeWidth="1.8" />
      <path d={area(dist.defaulted)} fill={C.accent} fillOpacity=".22" />
      <path d={line(dist.defaulted)} fill="none" stroke={C.accent} strokeWidth="1.8" />
      <line x1={tx} x2={tx} y1={T + 8} y2={H - B} stroke={C.text} strokeDasharray="2 3" />
      <text x={tx} y={T + 4} textAnchor={close && kx! > tx ? 'end' : 'middle'} fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.text}>cut {threshold.toFixed(2)}</text>
      {kx !== null && (
        <g>
          <line x1={kx} x2={kx} y1={T + 22} y2={H - B} stroke={C.amber} strokeDasharray="4 3" />
          <g transform={`translate(${kx > W - 110 ? kx - 92 : kx + 6}, ${T + 22})`}>
            <rect width="86" height="20" rx="4" fill={C.panel2} stroke={C.amber} strokeOpacity=".45" />
            <text x="8" y="14" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.amber}>max gap {dot(dist.ks_at, 2)}</text>
          </g>
        </g>
      )}
    </svg>
  )
}

export function CalibrationChart({ bins }: { bins: Obj[] }) {
  const raw = Math.max(0.2, ...bins.map((b) => Math.max(b.mean_predicted, b.observed_rate))) * 1.05
  const step = raw <= 0.4 ? 0.1 : 0.2
  const hi = Math.min(1, Math.ceil(raw / step - 1e-9) * step)
  const ticks = Array.from({ length: Math.round(hi / step) + 1 }, (_, i) => Math.round(i * step * 100) / 100)
  const sx = (v: number) => px(v / hi)
  const sy = (v: number) => py(v, 0, hi)
  const pts = bins.map((b) => [sx(b.mean_predicted), sy(b.observed_rate)] as [number, number])
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Calibration curve: observed default rate against mean predicted probability">
      <Grid yTicks={ticks} lo={0} hi={hi} xTicks={ticks.map((t) => t / hi)} xFmt={(v) => dot(Math.round(v * hi * 100) / 100, 1)} />
      <line x1={sx(0)} y1={sy(0)} x2={sx(hi)} y2={sy(hi)} stroke={C.green} strokeDasharray="4 4" strokeWidth="1.3" />
      <text x={sx(0) + 10} y={sy(hi) + 16} textAnchor="start" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12" fill={C.green}>perfect calibration</text>
      {bins.map((b, i) => <line key={i} x1={pts[i][0]} x2={pts[i][0]} y1={pts[i][1]} y2={sy(b.mean_predicted)} stroke={C.accent} strokeOpacity=".25" />)}
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={C.accent} strokeWidth="2" strokeLinejoin="round" />
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.6" fill={C.bg} stroke={C.accent} strokeWidth="1.8"><title>{`Bin ${bins[i].bin}: predicted ${bins[i].mean_predicted}, observed ${bins[i].observed_rate}`}</title></circle>)}
    </svg>
  )
}

export function TrendChart({ values, labels, limit, height = 240 }: { values: number[]; labels: string[]; limit?: number; height?: number }) {
  const w = 560, h = height, l = 44, r = 18, t = 18, b = 34
  const all = [...values, ...(limit != null ? [limit] : [])]
  let lo = Math.min(...all), hi = Math.max(...all)
  const pad = Math.max(0.02, (hi - lo) * 0.25)
  const tstep = hi - lo + 2 * pad > 0.3 ? 0.1 : hi - lo + 2 * pad > 0.12 ? 0.05 : 0.02
  lo = Math.floor((lo - pad) / tstep) * tstep
  hi = Math.ceil((hi + pad) / tstep) * tstep
  const X = (i: number) => (values.length === 1 ? (l + w - r) / 2 : l + (i * (w - l - r)) / (values.length - 1))
  const Y = (v: number) => t + (1 - (v - lo) / (hi - lo || 1)) * (h - t - b)
  const ticks = Array.from({ length: Math.round((hi - lo) / tstep) + 1 }, (_, i) => lo + i * tstep)
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="ROC-AUC across validation runs">
      {ticks.map((v, i) => (
        <g key={i}>
          <line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} stroke={C.raise} />
          <text x={l - 10} y={Y(v) + 4} textAnchor="end" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12.5" fill={C.faint}>{dot(v, 2)}</text>
        </g>
      ))}
      {limit != null && (
        <g>
          <line x1={l} x2={w - r} y1={Y(limit)} y2={Y(limit)} stroke={C.amber} strokeDasharray="5 4" />
          <text x={w - r} y={Y(limit) - 6} textAnchor="end" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12.5" fill={C.amber}>limit {limit.toFixed(2)}</text>
        </g>
      )}
      <polyline points={values.map((v, i) => `${X(i)},${Y(v)}`).join(' ')} fill="none" stroke={C.accent} strokeWidth="2" strokeLinejoin="round" />
      {values.map((v, i) => (
        <g key={i}>
          <circle cx={X(i)} cy={Y(v)} r={i === values.length - 1 ? 5.5 : 4.5} fill={i === values.length - 1 ? C.accent : C.bg} stroke={C.accent} strokeWidth="1.8"><title>{`${labels[i]}: ${v.toFixed(3)}`}</title></circle>
          <text x={X(i)} y={h - 10} textAnchor="middle" fontFamily="Geist Mono, ui-monospace, Menlo, monospace" fontSize="12.5" fill={C.dim}>{labels[i]}</text>
        </g>
      ))}
    </svg>
  )
}

/** Signed horizontal bar centred on zero: orange raises risk, blue lowers it. */
export function Diverge({ value, max }: { value: number; max: number }) {
  const w = Math.min(50, (Math.abs(value) / (max || 1)) * 50)
  return (
    <div className="diverge">
      <i style={value >= 0 ? { left: '50%', width: `${w}%`, background: C.accent } : { right: '50%', width: `${w}%`, background: C.blue }} />
      <b />
    </div>
  )
}

export function MarginBar({ value, limit, op, tone }: { value: number; limit: number; op: string; tone: string }) {
  // Position the value on a scale centred on the policy limit (marker in the middle).
  const span = Math.max(Math.abs(limit) * 0.6, 0.05)
  const rel = Math.max(-1, Math.min(1, (value - limit) / span))
  const left = 50 + Math.min(0, rel) * 50
  const width = Math.abs(rel) * 50
  const color = tone === 'green' ? 'var(--green)' : 'var(--amber)'
  return (
    <div className="margin-bar" title={`${value} ${op} ${limit}`}>
      <i style={{ left: `${left}%`, width: `${Math.max(width, 3)}%`, background: color }} />
      <b />
    </div>
  )
}