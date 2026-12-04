import { useMemo, useState } from 'react'
import type { Obj } from '../api'
import { useApp } from '../state'
import { go } from '../components/Shell'
import { Band, Btn, Card, KV } from '../components/ui'
import { TrendChart } from '../components/charts'
import { actionLabel, auditDetails, clock, f, MODEL_LABEL, MODEL_SHORT } from '../format'
import { useExports } from './Validation'

export function Reports() {
  const app = useApp()
  const exp = useExports(app.report)
  const [q, setQ] = useState('')
  const runs = app.runs
  const latest = app.report
  const open = app.registry.filter((m) => m.status === 'pending_review').length
  const limit = app.policy?.checks?.find((c: Obj) => c.key === 'roc_auc')?.limit
  const trend = runs.slice(-8)
  const events = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? app.audit.filter((e) => `${e.model_id} ${e.action} ${e.actor} ${e.details}`.toLowerCase().includes(s)) : app.audit
  }, [q, app.audit])

  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow"><span>Exports for reviewers</span><i>·</i><span>every action in the platform is logged</span></div>
          <h1>Reports &amp; audit</h1>
        </div>
        <div className="ph-actions">
          <Btn onClick={exp.json} disabled={!latest}>Download JSON</Btn>
          <Btn kind="primary" onClick={exp.pdf} busy={app.busy.pdf} disabled={!latest}>Download PDF</Btn>
        </div>
      </div>

      <div className="grid-2">
        <Card title="PDF validation report" note={latest ? `${latest.run_code} · ${MODEL_SHORT[latest.model_type]} v${latest.version}` : 'no run selected'}>
          <ul className="bullets">
            <li>Verdict, the four policy checks and holdout metrics</li>
            <li>Calibration, fairness and distribution test summaries</li>
            <li>The limitations list, ready to attach to a review ticket</li>
          </ul>
          <Btn kind="primary" onClick={exp.pdf} busy={app.busy.pdf} disabled={!latest} style={{ marginTop: 'auto' }}>Generate PDF</Btn>
        </Card>
        <Card title="JSON validation report" note="machine readable">
          <ul className="bullets">
            <li>Full response of the validation endpoint, including ROC points</li>
            <li>Score distribution, calibration bins and group metrics</li>
            <li>Ready for pipelines, tickets or version control</li>
          </ul>
          <Btn onClick={exp.json} disabled={!latest} style={{ marginTop: 'auto' }}>Download JSON</Btn>
        </Card>
      </div>

      <Band items={[
        { k: 'Validation runs', v: runs.length, sub: 'stored with metrics' },
        { k: 'Audit events', v: app.audit.length, sub: 'in this workspace' },
        { k: 'Latest run', v: runs.length ? runs[runs.length - 1].run_code : '—', text: true, sub: runs.length ? `${MODEL_SHORT[runs[runs.length - 1].model_type]} v${runs[runs.length - 1].model_version} · ${clock(runs[runs.length - 1].created_at)}` : 'none yet' },
        { k: 'Open reviews', v: open, tone: open ? 'amber' : 'green', sub: open ? 'awaiting a decision' : 'queue is clear' },
      ]} />

      <div className="split">
        <div className="col">
          <Card title="ROC-AUC across runs" note={limit ? `policy limit ${limit.toFixed(2)}` : ''}>
            {trend.length ? (
              <>
                <TrendChart values={trend.map((r) => r.metrics?.roc_auc ?? 0)} labels={trend.map((r) => `${MODEL_SHORT[r.model_type] === 'RForest' ? 'RF ' : ''}v${r.model_version}`)} limit={limit} />
                <div className="chart-foot"><span>{trend.map((r) => f(r.metrics?.roc_auc).replace(/^0/, '')).join(' · ')}</span><span>oldest → newest</span></div>
              </>
            ) : <p className="hint">Run a validation to start the trend.</p>}
          </Card>
          <Card title="Validation history" note="newest first" noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Run</th><th>Model</th><th>Created</th><th className="r">ROC-AUC</th><th className="r">Brier</th><th className="r">Findings</th></tr></thead>
                <tbody>
                  {[...runs].reverse().slice(0, 8).map((r) => (
                    <tr key={r.id} className={`click${r.id === app.currentRunId ? ' sel' : ''}`} onClick={() => app.selectRun(r.id)}>
                      <td className="m">{r.run_code}</td>
                      <td>{MODEL_LABEL[r.model_type]} v{r.model_version}</td>
                      <td className="m muted">{clock(r.created_at)}</td>
                      <td className={`m r ${limit && r.metrics?.roc_auc < limit ? 't-amber' : ''}`}>{f(r.metrics?.roc_auc)}</td>
                      <td className={`m r ${r.metrics?.brier_score > 0.2 ? 't-amber' : ''}`}>{f(r.metrics?.brier_score)}</td>
                      <td className={`m r ${r.validation_findings ? 't-amber' : ''}`}>{r.validation_findings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        <div className="col">
          <Card title={`Policy ${app.policy?.id || ''}`} note={`v${app.policy?.version || ''}`}>
            <KV rows={[
              ...(app.policy?.checks || []).map((c: Obj) => ({ k: c.label, v: `${c.op === '>=' ? '≥' : '≤'} ${c.limit.toFixed(2)}` })),
              { k: 'PSI low band', v: '< 0.10' }, { k: 'Distribution test', v: 'p < 0.05' },
            ]} />
          </Card>
          <Card title="Scope of this tool">
            <ul className="bullets">
              <li><b>Educational.</b> It shows model-risk workflows, not regulatory certification.</li>
              <li><b>No real lending.</b> Never use these scores for real credit decisions.</li>
              <li><b>Screening only.</b> Automated checks do not replace expert validation.</li>
            </ul>
            <Btn onClick={() => go('registry')} style={{ marginTop: 'auto' }}>Open review queue</Btn>
          </Card>
        </div>
      </div>

      <Card title="Audit log" note={<input className="inp" style={{ height: 30, width: 220, fontFamily: 'var(--sans)' }} placeholder="Filter events" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter audit events" />} className="flush">
        <div className="tbl-wrap">
          <table className="t">
            <thead><tr><th>Time</th><th>Subject</th><th>Event</th><th>Actor</th><th>Details</th></tr></thead>
            <tbody>
              {events.slice(0, 60).map((e) => (
                <tr key={e.id}>
                  <td className="m muted" style={{ whiteSpace: 'nowrap' }}>{clock(e.created_at)}</td>
                  <td className="m">{e.model_id}</td>
                  <td className="b">{actionLabel(e)}</td>
                  <td className="m muted nw">{e.actor}</td>
                  <td className="m muted" style={{ fontSize: 12 }}>{auditDetails(e)}</td>
                </tr>
              ))}
              {!events.length && <tr><td colSpan={5} className="muted">No events match “{q}”.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
