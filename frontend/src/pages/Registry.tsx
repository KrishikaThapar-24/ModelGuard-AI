import { useEffect, useState } from 'react'
import * as api from '../api'
import type { Obj } from '../api'
import { useApp } from '../state'
import { go } from '../components/Shell'
import { Band, Btn, Card, Field, KV, Pill, Seg } from '../components/ui'
import { agoLong, f, MODEL_LABEL, statusOf } from '../format'

export function Registry() {
  const app = useApp()
  const reg = app.registry
  const [sel, setSel] = useState<string | null>(null)
  const [reviewer, setReviewer] = useState(app.user)
  const [decision, setDecision] = useState('needs_changes')
  const [notes, setNotes] = useState('')
  useEffect(() => {
    if (!sel || !reg.some((m) => m.model_id === sel)) setSel(app.report?.model_id || reg[0]?.model_id || null)
  }, [reg, app.report?.model_id])
  const m = reg.find((x) => x.model_id === sel)
  useEffect(() => { if (m) { setNotes(m.notes || ''); if (m.decision) setDecision(m.decision) } }, [m?.model_id])

  const counts = (s: string) => reg.filter((x) => x.status === s)
  const label = (x?: Obj) => (x ? `${MODEL_LABEL[x.model_type]} v${x.version}` : '—')
  const first = (s: string) => counts(s).map(label).slice(0, 2).join(', ') || 'none'
  const types = new Set(reg.map((x) => x.model_type)).size
  const history = [...app.runs].reverse()

  const record = () => m && app.task('review', async () => {
    await api.submitReview(m.model_id, reviewer, decision, notes)
    await app.refresh()
  }, `Decision recorded for ${label(m)}`)

  if (!reg.length) {
    return (
      <div className="page">
        <div className="ph"><div className="ph-text"><div className="eyebrow"><span>Versioned model metadata</span></div><h1>Registry &amp; review</h1></div>
          <div className="ph-actions"><Btn kind="primary" onClick={() => go('data')}>Train a model</Btn></div></div>
        <Card title="The registry is empty" note="SQLite">
          <p className="hint" style={{ fontSize: 14 }}>Every trained model is registered here with its version, split strategy and review status. Train one on the Data &amp; training page, or run the demo pipeline from Validation.</p>
          <div style={{ display: 'flex', gap: 8 }}><Btn kind="primary" onClick={() => app.runDemoPipeline()} busy={app.busy.demo}>Run demo pipeline</Btn><Btn onClick={() => go('data')}>Data &amp; training</Btn></div>
        </Card>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow"><span>Versioned model metadata</span><i>·</i><span>reviewer decisions are written to the audit log</span></div>
          <h1>Registry &amp; review</h1>
        </div>
        <div className="ph-actions">
          <Btn onClick={() => go('reports')}>Audit log</Btn>
          <Btn kind="primary" onClick={() => go('data')}>Train new version</Btn>
        </div>
      </div>

      <Band items={[
        { k: 'Registered models', v: reg.length, sub: `across ${types} model type${types === 1 ? '' : 's'}` },
        { k: 'Awaiting review', v: counts('pending_review').length, tone: counts('pending_review').length ? 'amber' : undefined, sub: first('pending_review') },
        { k: 'Approved', v: counts('approved').length, tone: 'green', sub: first('approved') },
        { k: 'Needs changes', v: counts('needs_changes').length, sub: first('needs_changes') },
        { k: 'Rejected', v: counts('rejected').length, tone: counts('rejected').length ? 'red' : undefined, sub: first('rejected') },
      ]} />

      <div className="split">
        <div className="col">
          <Card title="Model registry" note="select a row to review it" noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Model</th><th>Version</th><th>Split</th><th className="r">ROC-AUC</th><th>Status</th><th>Reviewer</th><th>Created</th></tr></thead>
                <tbody>
                  {reg.map((x) => {
                    const st = statusOf(x.status)
                    return (
                      <tr key={x.model_id} className={`click${x.model_id === sel ? ' sel' : ''}`} onClick={() => setSel(x.model_id)}>
                        <td><b style={{ color: 'var(--text)' }}>{MODEL_LABEL[x.model_type]}</b><div className="mono faint" style={{ fontSize: 11 }}>{x.model_id}</div></td>
                        <td className="m">v{x.version}</td>
                        <td className="m muted nw">{x.split_strategy === 'out_of_time' ? 'out-of-time' : 'random'}</td>
                        <td className="m r">{f(x.latest_metrics?.roc_auc)}</td>
                        <td className="nw"><Pill tone={st.tone}>{x.status === 'pending_review' ? 'awaiting review' : st.label}</Pill></td>
                        <td className="m muted nw">{x.reviewer || 'none yet'}</td>
                        <td className="m muted" style={{ whiteSpace: 'nowrap' }}>{agoLong(x.created_at)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Validation history" note="every run is stored, newest first" noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Run</th><th>Model</th><th className="r">ROC-AUC</th><th className="r">Brier</th><th className="r">Findings</th><th>Outcome</th></tr></thead>
                <tbody>
                  {history.slice(0, 8).map((r) => (
                    <tr key={r.id} className={`click${r.id === app.currentRunId ? ' sel' : ''}`} onClick={() => { app.selectRun(r.id); go('validation/overview') }}>
                      <td className="m">{r.run_code}</td>
                      <td>{MODEL_LABEL[r.model_type]} v{r.model_version}</td>
                      <td className={`m r ${r.metrics?.roc_auc < 0.65 ? 't-amber' : ''}`}>{f(r.metrics?.roc_auc)}</td>
                      <td className={`m r ${r.metrics?.brier_score > 0.2 ? 't-amber' : ''}`}>{f(r.metrics?.brier_score)}</td>
                      <td className={`m r ${r.validation_findings ? 't-amber' : ''}`}>{r.validation_findings}</td>
                      <td className="nw">{r.validation_findings ? <Pill tone="amber">review required</Pill> : <Pill tone="green">clean</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Reviewer checklist" note="suggested before deciding" noteSans>
            <ul className="bullets">
              <li><b>Every failed check</b> has a written explanation or a remediation plan.</li>
              <li><b>Calibration and fairness</b> were looked at, not only ROC-AUC.</li>
              <li><b>Out-of-time result</b> is consistent with the random holdout story.</li>
              <li><b>Limitations</b> of this educational assessment were read and accepted.</li>
            </ul>
          </Card>
        </div>
        <div className="col">
          <Card title="Submit review" note={m ? `${m.model_id} · v${m.version}` : ''}>
            <Field label="Reviewer" htmlFor="rr"><input id="rr" className="inp" value={reviewer} onChange={(e) => setReviewer(e.target.value)} /></Field>
            <div className="field"><span className="k">Decision</span>
              <Seg label="Decision" value={decision} onChange={setDecision} options={[{ v: 'approved', l: 'Approve' }, { v: 'needs_changes', l: <>Needs<br />changes</> }, { v: 'rejected', l: 'Reject' }]} />
            </div>
            <Field label="Notes" htmlFor="nn"><textarea id="nn" className="inp" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Explain the decision. Recorded with your name in the audit log." /></Field>
            <Btn kind="primary" onClick={record} busy={app.busy.review} disabled={!m || reviewer.trim().length < 2}>Record decision</Btn>
          </Card>
          <Card title="Model card" note={m?.model_id}>
            {m && <KV rows={[
              { k: 'Type', v: m.model_type },
              { k: 'Dataset', v: m.meta?.dataset_name || m.dataset_id },
              { k: 'Target', v: m.target },
              { k: 'Features', v: `${m.meta?.numeric_features?.length ?? 0} numeric${m.meta?.categorical_features?.length ? ` · ${m.meta.categorical_features.length} categorical` : ''}` },
              { k: 'Split', v: m.split_strategy === 'out_of_time' ? 'out-of-time' : 'random' },
              { k: 'Cutoff', v: m.meta?.cutoff || '—' },
              { k: 'Train / holdout', v: `${m.meta?.train_rows ?? '—'} / ${m.meta?.test_rows ?? '—'}` },
              { k: 'Latest run', v: m.latest_run || 'not validated' },
              { k: 'Status', v: m.status === 'pending_review' ? 'awaiting review' : statusOf(m.status).label, tone: statusOf(m.status).tone },
            ]} />}
          </Card>
        </div>
      </div>
    </div>
  )
}
