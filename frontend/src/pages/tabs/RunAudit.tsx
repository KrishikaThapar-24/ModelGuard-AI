import type { Obj } from '../../api'
import { useApp } from '../../state'
import { Band, Card, KV, Pill } from '../../components/ui'
import { actionLabel, dur, auditDetails, clock, f, MODEL_LABEL, statusOf } from '../../format'

export function RunAudit({ report }: { report: Obj }) {
  const app = useApp()
  const ds = report.model?.dataset_id
  const events = app.audit.filter((e) => e.model_id === report.model_id || e.model_id === ds)
  const runs = app.runs.filter((r) => r.model_id === report.model_id).slice().reverse()
  const reg = app.registry.find((x) => x.model_id === report.model_id)
  const st = statusOf(reg?.status)
  const reviews = events.filter((e) => e.action === 'review_submitted').length
  const exports = events.filter((e) => e.action === 'report_exported').length

  return (
    <>
      <Band items={[
        { k: 'Events for this model', v: events.length, sub: 'append-only, newest first' },
        { k: 'Validation runs', v: runs.length, sub: `latest ${runs[0]?.run_code || '—'}` },
        { k: 'Reviews', v: reviews, sub: reg?.reviewer ? `last by ${reg.reviewer}` : 'none recorded yet' },
        { k: 'Exports', v: exports, sub: 'JSON and PDF reports' },
      ]} />
      <div className="split">
        <div className="col">
          <Card title="Runs of this model" note="every validation is stored" className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Run</th><th>Time</th><th className="r">Threshold</th><th>Group</th><th className="r">ROC-AUC</th><th className="r">Brier</th><th className="r">Findings</th></tr></thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} className={`click${r.id === app.currentRunId ? ' sel' : ''}`} onClick={() => app.selectRun(r.id)}>
                      <td className="m">{r.run_code}</td>
                      <td className="m muted">{clock(r.created_at)}</td>
                      <td className="m r">{r.threshold.toFixed(2)}</td>
                      <td className="m">{r.group_column || '—'}</td>
                      <td className="m r">{f(r.metrics?.roc_auc)}</td>
                      <td className="m r">{f(r.metrics?.brier_score)}</td>
                      <td className={`m r ${r.validation_findings ? 't-amber' : 't-green'}`}>{r.validation_findings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Audit log" note="SQLite · append only" className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Time</th><th>Subject</th><th>Event</th><th>Actor</th><th>Details</th></tr></thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className="m muted" style={{ whiteSpace: 'nowrap' }}>{clock(e.created_at)}</td>
                      <td className="m">{e.model_id === ds ? 'dataset' : e.model_id}</td>
                      <td className="b">{actionLabel(e)}</td>
                      <td className="m muted nw">{e.actor}</td>
                      <td className="m muted" style={{ fontSize: 12 }}>{auditDetails(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        <div className="col">
          <Card title="Model card" note={report.model_id}>
            <KV rows={[
              { k: 'Model', v: `${MODEL_LABEL[report.model_type]} v${report.version}` },
              { k: 'Dataset', v: report.model?.dataset_name },
              { k: 'Features', v: `${report.model?.features?.length ?? 0} inputs` },
              { k: 'Split', v: report.split_strategy === 'out_of_time' ? 'out-of-time' : 'random' },
              { k: 'Trained in', v: dur(report.model?.train_seconds) },
              { k: 'Status', v: st.label, tone: st.tone },
            ]} />
          </Card>
          <Card title="What gets logged">
            <ul className="bullets">
              <li><b>Data.</b> Every upload with row, column and missing-cell counts.</li>
              <li><b>Models.</b> Type, version, split strategy, seed and training time.</li>
              <li><b>Validation.</b> Each run with threshold, group column and findings.</li>
              <li><b>Decisions.</b> Reviewer name, decision and notes, plus every export.</li>
            </ul>
            <div style={{ marginTop: 'auto' }}><Pill tone={st.tone}>current status: {st.label}</Pill></div>
          </Card>
        </div>
      </div>
    </>
  )
}
