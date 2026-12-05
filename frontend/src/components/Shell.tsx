import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../state'
import { readPalette } from './charts'
import { ago, dot, f0, initials, MODEL_LABEL, MODEL_SHORT, statusOf } from '../format'

export type Route = { page: string; tab?: string }
export const go = (path: string) => { window.location.hash = `#/${path}` }

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const app = useApp()
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useTheme()
  const [palette, setPalette] = useState(false)
  const [policyOpen, setPolicyOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
      if (e.key === 'Escape') { setPalette(false); setPolicyOpen(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => setOpen(false), [route.page, route.tab])

  const current = app.registry.find((m) => m.model_id === app.report?.model_id)
  const pending = app.registry.filter((m) => m.status === 'pending_review').length
  const recent = [...app.runs].reverse().slice(0, 5)
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
  const ds = app.datasets.find((d) => d.dataset_id === app.datasetId)

  const nav = [
    { id: 'validation', label: 'Validation', count: current ? `v${current.version}` : app.runs.length ? `${app.runs.length}` : '' },
    { id: 'data', label: 'Data & training', count: app.datasets.length ? String(app.datasets.length) : '' },
    { id: 'drift', label: 'Drift monitor', count: '' },
    { id: 'registry', label: 'Registry & review', count: app.registry.length ? String(app.registry.length) : '' },
    { id: 'reports', label: 'Reports & audit', count: pending ? `${pending} open` : '' },
  ]

  return (
    <div className="app">
      <header className="topbar">
        <button className="btn sm menu-btn" aria-label="Open menu" onClick={() => setOpen((o) => !o)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
        <a className="brand" href="#/validation/overview"><span className="brand-mark">M</span>modelguard</a>
        <nav className="crumbs" aria-label="Breadcrumb">
          <i>/</i><span>credit-risk</span><i>/</i><b>{ds?.filename?.replace(/\.csv$/i, '') || 'pd-scorecard'}</b>
        </nav>
        <button className="search" onClick={() => setPalette(true)} aria-label="Search runs, models, features">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <span>Search runs, models, features</span>
          <span className="kbd">{isMac ? '⌘' : 'Ctrl'} K</span>
        </button>
        <span className="api" title={app.health.status === 'ok' ? `Backend v${app.health.version}` : 'Backend not reachable'}>
          <span className={`dot ${app.health.status === 'ok' ? 'ok' : app.health.status === 'down' ? 'bad' : 'wait'}`} />
          <span>{app.health.status === 'ok' ? `api · ${app.health.ms} ms` : app.health.status === 'down' ? 'api offline' : 'api …'}</span>
        </span>
        <ThemePicker theme={theme} setTheme={setTheme} />
        <button className="avatar" title={`Signed in as ${app.user}. Click to change.`} onClick={() => {
          const n = window.prompt('Your name (used for audit entries and reviews)', app.user)
          if (n && n.trim().length > 1) app.setUser(n.trim())
        }}>{initials(app.user)}</button>
      </header>

      <div className="body">
        <aside className={`sidebar${open ? ' open' : ''}`}>
          <div>
            <div className="side-label">Workspace</div>
            <nav className="nav" aria-label="Main">
              {nav.map((n) => (
                <a key={n.id} href={`#/${n.id}${n.id === 'validation' ? '/overview' : ''}`} className={route.page === n.id ? 'on' : ''} aria-current={route.page === n.id ? 'page' : undefined}>
                  <span>{n.label}</span><span className="count">{n.count}</span>
                </a>
              ))}
            </nav>
          </div>

          <div>
            <div className="side-label"><span>Recent runs</span><a href="#/data">+ new</a></div>
            {recent.length ? (
              <ul className="runs">
                {recent.map((r) => {
                  const st = statusOf(r.status)
                  const auc = r.metrics?.roc_auc
                  const below = app.policy && auc != null && auc < app.policy.checks[0].limit
                  return (
                    <li key={r.id}>
                      <button className={r.id === app.currentRunId ? 'on' : ''} onClick={() => { app.selectRun(r.id); go('validation/overview') }}>
                        <span className="code">{r.run_code}</span>
                        <span className={`auc ${below ? 't-accent' : ''}`}>{dot(auc)}</span>
                        <span className="sub">{MODEL_SHORT[r.model_type] || r.model_type} v{r.model_version} · {ago(r.created_at)}</span>
                        <span className={`st t-${st.tone}`}>{st.label}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="hint" style={{ padding: '0 12px' }}>No runs yet. Validation results appear here as soon as you run one.</p>}
          </div>

          <div>
            <div className="side-label">Datasets</div>
            {app.datasets.length ? app.datasets.slice(0, 4).map((d) => (
              <button key={d.dataset_id} className={`ds${d.dataset_id === app.datasetId ? ' on' : ''}`} onClick={() => { app.setDatasetId(d.dataset_id); go('data') }}>
                <span className="mono">{d.filename}</span>
                <span>{f0(d.rows)} rows · {d.columns} columns</span>
              </button>
            )) : <p className="hint" style={{ padding: '0 12px' }}>Upload a CSV on the Data &amp; training page.</p>}
          </div>

          <div className="policy-box">
            <b>Policy {app.policy?.id || 'MRM-CR-07'}</b>
            <p>{app.policy?.checks?.length ?? 4} checks gate approval. Limits are versioned with each run.</p>
            <button onClick={() => setPolicyOpen(true)}>View policy →</button>
          </div>
        </aside>

        <main className="main" id="main">
          <div key={theme} style={{ display: 'contents' }}>{children}</div>
          <footer className="status-bar">
            {app.report ? (
              <>
                <span>holdout n={app.report.metrics.test_rows}</span>
                <span>train n={app.report.model?.train_rows ?? '—'}</span>
              </>
            ) : <span>{app.runs.length} runs · {app.audit.length} audit events</span>}
            {app.health.libs && <span>sklearn {app.health.libs.sklearn} · shap {app.health.libs.shap} · scipy {app.health.libs.scipy}</span>}
            <span>{app.report?.model?.dataset_name === 'credit_demo.csv' ? 'demo data' : 'live data'} · v{app.health.version || '1.1.0'}</span>
          </footer>
        </main>
      </div>

      {palette && <Palette onClose={() => setPalette(false)} />}
      {policyOpen && <PolicyModal onClose={() => setPolicyOpen(false)} />}

      <div className="toasts" role="status" aria-live="polite">
        {app.toasts.map((t) => (
          <div key={t.id} className={`toast${t.kind === 'err' ? ' err' : ''}`}>
            <span className={`dot ${t.kind === 'err' ? 'bad' : 'ok'}`} style={{ marginTop: 6 }} />
            <span>{t.text}</span>
            <button aria-label="Dismiss" onClick={() => app.dismiss(t.id)}>✕</button>
          </div>
        ))}
      </div>
    </div>
  )
}

function Palette({ onClose }: { onClose: () => void }) {
  const app = useApp()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const items = useMemo(() => {
    const out: { kind: string; label: string; meta: string; act: () => void }[] = [
      ['Overview', 'validation/overview'], ['Calibration & stability', 'validation/calibration'], ['Fairness', 'validation/fairness'],
      ['Explainability', 'validation/explainability'], ['Audit log', 'validation/audit'], ['Data & training', 'data'],
      ['Drift monitor', 'drift'], ['Registry & review', 'registry'], ['Reports & audit', 'reports'],
    ].map(([l, p]) => ({ kind: 'page', label: l, meta: `#/${p}`, act: () => go(p) }))
    ;[...app.runs].reverse().forEach((r) => out.push({
      kind: 'run', label: `${r.run_code} · ${MODEL_LABEL[r.model_type] || r.model_type} v${r.model_version}`,
      meta: `AUC ${dot(r.metrics?.roc_auc)}`, act: () => { app.selectRun(r.id); go('validation/overview') },
    }))
    app.registry.forEach((m) => out.push({
      kind: 'model', label: `${MODEL_LABEL[m.model_type] || m.model_type} v${m.version}`, meta: m.model_id,
      act: () => { if (m.latest_run_id) app.selectRun(m.latest_run_id); go('registry') },
    }))
    const feats = new Set<string>()
    app.registry.forEach((m) => (m.meta?.features || []).forEach((x: string) => feats.add(x)))
    feats.forEach((x) => out.push({ kind: 'feature', label: x, meta: 'explainability', act: () => go('validation/explainability') }))
    app.datasets.forEach((d) => out.push({ kind: 'dataset', label: d.filename, meta: `${f0(d.rows)} rows`, act: () => { app.setDatasetId(d.dataset_id); go('data') } }))
    const s = q.trim().toLowerCase()
    return (s ? out.filter((x) => `${x.kind} ${x.label} ${x.meta}`.toLowerCase().includes(s)) : out).slice(0, 40)
  }, [q, app])
  const pick = (n: number) => { items[n]?.act(); onClose() }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
        <input ref={ref} className="inp" placeholder="Search runs, models, features, pages" value={q}
          onChange={(e) => { setQ(e.target.value); setI(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
            if (e.key === 'Enter') pick(i)
          }} />
        <div className="cmd-list">
          {items.length ? items.map((x, n) => (
            <button key={n} className={n === i ? 'on' : ''} onMouseEnter={() => setI(n)} onClick={() => pick(n)}>
              <span className="kind">{x.kind}</span><span className="lbl">{x.label}</span><span className="meta">{x.meta}</span>
            </button>
          )) : <p className="hint" style={{ padding: 14 }}>Nothing matches “{q}”.</p>}
        </div>
      </div>
    </div>
  )
}

function PolicyModal({ onClose }: { onClose: () => void }) {
  const { policy } = useApp()
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Policy" onClick={(e) => e.stopPropagation()}>
        <header className="card-h"><h2>Policy {policy?.id}</h2><span className="note">v{policy?.version}</span></header>
        <div className="card-b">
          <p className="hint">A model version can only move forward when every check below is within its limit, or a reviewer records a decision with conditions.</p>
          <dl className="kv" style={{ margin: 0 }}>
            {(policy?.checks || []).map((c: any) => <div key={c.key}><dt>{c.label}</dt><dd>{c.op === '>=' ? '≥' : '≤'} {c.limit.toFixed(2)}</dd></div>)}
            {(policy?.screening || []).map((c: any) => <div key={c.label}><dt>{c.label}</dt><dd>{c.value}</dd></div>)}
          </dl>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

/* ---------- Colour themes: each one is a block of CSS variables in styles.css ([data-theme="…"]) ---------- */
export const THEMES = [
  { id: 'ember', label: 'Ember', swatch: '#ff8a4c' },
  { id: 'ocean', label: 'Ocean', swatch: '#4cc3ff' },
  { id: 'violet', label: 'Violet', swatch: '#a78bfa' },
  { id: 'emerald', label: 'Emerald', swatch: '#34d399' },
]
function applyTheme(id: string) {
  document.documentElement.dataset.theme = id
  readPalette()
}
function useTheme(): [string, (t: string) => void] {
  const [theme, set] = useState(() => {
    let t = 'ember'
    try { t = localStorage.getItem('mg-theme') || 'ember' } catch { /* storage unavailable */ }
    if (!THEMES.some((x) => x.id === t)) t = 'ember'
    applyTheme(t)
    return t
  })
  const setTheme = (t: string) => {
    applyTheme(t)
    try { localStorage.setItem('mg-theme', t) } catch { /* storage unavailable */ }
    set(t)
  }
  return [theme, setTheme]
}
function ThemePicker({ theme, setTheme }: { theme: string; setTheme: (t: string) => void }) {
  const [show, setShow] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!show) return
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setShow(false) }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [show])
  const cur = THEMES.find((t) => t.id === theme) || THEMES[0]
  return (
    <div className="theme-pick" ref={ref}>
      <button className="theme-btn" aria-label="Change colour theme" aria-expanded={show} onClick={() => setShow((v) => !v)}>
        <i style={{ background: cur.swatch }} /><span>{cur.label}</span>
      </button>
      {show && (
        <div className="theme-menu" role="menu">
          {THEMES.map((t) => (
            <button key={t.id} role="menuitemradio" aria-checked={t.id === theme} className={t.id === theme ? 'on' : ''} onClick={() => { setTheme(t.id); setShow(false) }}>
              <i style={{ background: t.swatch }} />{t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}