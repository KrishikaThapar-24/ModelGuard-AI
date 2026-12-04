import { useEffect, useRef, useState } from 'react'
import * as api from '../api'
import type { Obj } from '../api'
import { useApp } from '../state'
import { Band, Bar, Btn, Card, DropZone, KV, Pill } from '../components/ui'
import { f, f0 } from '../format'

// Kept at module level so results survive navigation between pages.
let cache: { ref: File | null; cur: File | null; refCols: string[]; curCols: string[]; refRows: number; curRows: number; result: Obj | null } =
  { ref: null, cur: null, refCols: [], curCols: [], refRows: 0, curRows: 0, result: null }

async function peek(file: File) {
  const text = await file.text()
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  return { cols: (lines[0] || '').split(',').map((c) => c.trim().replace(/^"|"$/g, '')), rows: Math.max(0, lines.length - 1) }
}

async function demoSplit() {
  const text = await (await api.getDemoFile()).text()
  const lines = text.trim().split(/\r?\n/)
  const head = lines[0], body = lines.slice(1)
  const mid = Math.floor(body.length / 2)
  return [
    new File([[head, ...body.slice(0, mid)].join('\n')], 'reference_period.csv', { type: 'text/csv' }),
    new File([[head, ...body.slice(mid)].join('\n')], 'current_period.csv', { type: 'text/csv' }),
  ]
}

const bandTone = (b: string) => (b === 'high' ? 'red' : b === 'moderate' ? 'amber' : 'green')

export function Drift() {
  const app = useApp()
  const [s, setS] = useState(cache)
  const update = (x: Partial<typeof cache>) => setS((p) => (cache = { ...p, ...x }))
  const auto = useRef(false)

  const setFile = async (which: 'ref' | 'cur', file: File) => {
    const p = await peek(file)
    update(which === 'ref' ? { ref: file, refCols: p.cols, refRows: p.rows, result: null } : { cur: file, curCols: p.cols, curRows: p.rows, result: null })
  }
  const run = (ref = s.ref, cur = s.cur) => {
    if (!ref || !cur) { app.toast('Load both a reference and a current file first.', 'err'); return }
    return app.task('drift', async () => {
      const r = await api.runDrift(ref, cur, app.user)
      update({ result: r })
      app.refresh()
    })
  }
  const loadDemo = () => app.task('driftDemo', async () => {
    const [a, b] = await demoSplit()
    const pa = await peek(a), pb = await peek(b)
    update({ ref: a, cur: b, refCols: pa.cols, curCols: pb.cols, refRows: pa.rows, curRows: pb.rows, result: null })
    const r = await api.runDrift(a, b, app.user)
    update({ result: r })
    app.refresh()
  })
  useEffect(() => {
    if (!auto.current && !cache.result && !cache.ref && app.health.status === 'ok') { auto.current = true; loadDemo() }
  }, [app.health.status])

  const r = s.result
  const feats: Obj[] = r ? [...r.features].sort((a, b) => b.psi - a.psi) : []
  const tests: Obj[] = r?.distribution_tests?.comparisons || []
  const flagged = tests.filter((t) => t.p_value != null && t.p_value < 0.05)
  const elevated = feats.filter((x) => x.psi >= 0.1)
  const scale = Math.max(0.3, ...feats.map((x) => x.psi * 1.1))

  const fileCard = (which: 'ref' | 'cur') => {
    const file = which === 'ref' ? s.ref : s.cur
    const cols = which === 'ref' ? s.refCols : s.curCols
    const rows = which === 'ref' ? s.refRows : s.curRows
    return (
      <Card title={which === 'ref' ? 'Reference file' : 'Current file'} note={file ? <Pill tone="green">loaded</Pill> : <Pill tone="grey">empty</Pill>}>
        {file ? (
          <>
            <KV rows={[{ k: 'File', v: file.name }, { k: 'Size', v: `${f0(rows)} rows · ${cols.length} columns` }]} />
            <div className="tags">{cols.map((c) => <span key={c} className={`tag${(which === 'ref' ? s.curCols : s.refCols).includes(c) ? ' on' : ''}`}>{c}</span>)}</div>
            <label className="btn block" style={{ marginTop: 'auto' }}>
              Replace file
              <input type="file" accept=".csv" hidden onChange={(e) => { const x = e.target.files?.[0]; if (x) setFile(which, x); e.target.value = '' }} />
            </label>
          </>
        ) : <DropZone onFile={(x) => setFile(which, x)} sub={which === 'ref' ? 'The period the model was built on.' : 'The period you want to screen.'} />}
      </Card>
    )
  }

  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow"><span>Monitoring</span><i>·</i><span>population stability between two uploaded files</span></div>
          <h1>Drift monitor</h1>
        </div>
        <div className="ph-actions">
          <Btn onClick={loadDemo} busy={app.busy.driftDemo}>Load demo periods</Btn>
          <Btn onClick={() => update({ ref: s.cur, cur: s.ref, refCols: s.curCols, curCols: s.refCols, refRows: s.curRows, curRows: s.refRows, result: null })} disabled={!s.ref && !s.cur}>Swap files</Btn>
          <Btn kind="primary" onClick={() => run()} busy={app.busy.drift} disabled={!s.ref || !s.cur}>Run comparison</Btn>
        </div>
      </div>

      <div className="grid-2">{fileCard('ref')}{fileCard('cur')}</div>

      {r ? (
        <>
          <Band items={[
            { k: 'Highest PSI', v: f(feats[0]?.psi), tone: bandTone(feats[0]?.screening_band), sub: `${feats[0]?.feature} · ${feats[0]?.screening_band} band` },
            { k: 'Columns screened', v: feats.length, sub: 'shared by both files' },
            { k: 'Moderate or high', v: elevated.length, tone: elevated.length ? 'amber' : 'green', sub: 'PSI at or above 0.10' },
            { k: 'Tests flagged', v: <>{flagged.length}<small>/{tests.length}</small></>, tone: flagged.length ? 'amber' : 'green', sub: 'KS and chi-square, p < 0.05' },
          ]} />
          <div className="split">
            <Card title="Population stability index" note={`bar scale 0 to ${scale.toFixed(2)}`} className="flush">
              <div className="tbl-wrap">
                <table className="t">
                  <thead><tr><th>Column</th><th className="r">PSI</th><th style={{ width: '40%' }}>Position against bands</th><th>Band</th></tr></thead>
                  <tbody>
                    {feats.map((x) => (
                      <tr key={x.feature}>
                        <td className="b">{x.feature}</td>
                        <td className="m r">{f(x.psi)}</td>
                        <td>
                          <div className="hbar thick" style={{ overflow: 'visible' }}>
                            <i style={{ width: `${Math.min(100, (x.psi / scale) * 100)}%`, background: `var(--${bandTone(x.screening_band)})` }} />
                            <span className="mark" style={{ left: `${(0.1 / scale) * 100}%`, background: 'var(--dim)' }} />
                            <span className="mark" style={{ left: `${(0.25 / scale) * 100}%`, background: 'var(--dim)' }} />
                          </div>
                        </td>
                        <td><Pill tone={bandTone(x.screening_band)}>{x.screening_band}</Pill></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <div className="col">
              <Card title="Screening bands">
                <KV rows={[{ k: 'Low', v: 'PSI < 0.10', tone: 'green' }, { k: 'Moderate', v: '0.10 – 0.25', tone: 'amber' }, { k: 'High', v: 'PSI ≥ 0.25', tone: 'red' }, { k: 'Marker lines', v: '0.10 and 0.25' }]} />
              </Card>
              <Card title="How to use this">
                <ul className="bullets">
                  <li><b>Screening, not proof.</b> PSI does not show concept drift or lost accuracy.</li>
                  <li><b>Date and target columns</b> are listed because they exist in both files. Read them as context.</li>
                  <li><b>Moderate or high?</b> Inspect the column, then re-validate the model.</li>
                </ul>
              </Card>
            </div>
          </div>
          <Card title="Reference vs current distribution tests" note="KS for numeric columns, chi-square homogeneity for categorical ones" noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Column</th><th>Test</th><th className="r">Statistic</th><th className="r">P-value</th><th>Result</th></tr></thead>
                <tbody>
                  {tests.map((t) => (
                    <tr key={t.feature}>
                      <td className="b">{t.feature}</td>
                      <td className="m muted">{t.test}</td>
                      <td className="m r">{t.statistic == null ? '—' : t.statistic > 100 ? t.statistic.toFixed(1) : f(t.statistic)}</td>
                      <td className="m r">{f(t.p_value)}</td>
                      <td>{t.p_value == null ? <Pill tone="grey">n/a</Pill> : t.p_value < 0.05 ? <Pill tone="amber">shift</Pill> : <Pill tone="green">no shift</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <Card title={app.busy.drift || app.busy.driftDemo ? 'Comparing files…' : 'Ready to compare'} note="PSI · KS · chi-square">
          <div className="grid-3">
            {[['Population stability', 'Ten quantile bins from the reference file; PSI per shared column.'], ['Distribution tests', 'Two-sample KS for numeric columns, chi-square homogeneity for categories.'], ['Bands', 'Low below 0.10, moderate to 0.25, high above. Results are logged to the audit trail.']].map(([t, d]) => (
              <div key={t}><b style={{ fontSize: 13.5 }}>{t}</b><p className="hint" style={{ marginTop: 4 }}>{d}</p></div>
            ))}
          </div>
          {(app.busy.drift || app.busy.driftDemo) && <Bar value={60} color="var(--accent)" />}
        </Card>
      )}
    </div>
  )
}
