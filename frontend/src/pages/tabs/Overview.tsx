import { useEffect, useState } from 'react'
import * as api from '../../api'
import type { Obj } from '../../api'
import { useApp } from '../../state'
import { Band, BarRow, Btn, Card, Field, KV, Pill } from '../../components/ui'
import { MarginBar, RocChart, ScoreChart } from '../../components/charts'
import { actionLabel, clock, dot, f, pct, signed, statusOf } from '../../format'

const PHRASE: Record<string, string> = {
  roc_auc: 'holdout discrimination', auc_gap: 'stability between train and holdout',
  minority_share: 'class balance', brier_score: 'probability calibration',
}
const TAG: Record<string, string> = { roc_auc: 'ROC-AUC', auc_gap: 'AUC GAP', minority_share: 'BALANCE', brier_score: 'BRIER' }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export function findingText(c: Obj, report: Obj) {
  const lim = c.limit.toFixed(2)
  if (c.key === 'roc_auc') return `${f(c.value)} is below the ${lim} limit by ${Math.abs(c.margin).toFixed(3)}`
  if (c.key === 'brier_score') return `${f(c.value)} is above the ${lim} limit; calibration error (ECE) is ${f(report.expected_calibration_error)}`
  if (c.key === 'auc_gap') return `${f(c.value)} is above the ${lim} limit (train ${f(report.metrics.train_roc_auc)})`
  return `${f(c.value)} is below the ${lim} limit`
}

export function Overview({ report, previous }: { report: Obj; previous: Obj | null }) {
  const app = useApp()
  const m = report.metrics
  const reg = app.registry.find((x) => x.model_id === report.model_id)
  const status = reg?.status || 'pending_review'
  const failed = report.checks.filter((c: Obj) => c.status !== 'pass')
  const passed = report.checks.filter((c: Obj) => c.status === 'pass')
  const total = report.checks.length
  const [reviewer, setReviewer] = useState(app.user)
  const [note, setNote] = useState('')
  useEffect(() => { setNote(reg?.notes || ''); setReviewer(reg?.reviewer || app.user) }, [report.model_id, reg?.notes, reg?.reviewer, app.user])

  const decide = (decision: string) => app.task('review', async () => {
    await api.submitReview(report.model_id, reviewer, decision, note)
    await app.refresh()
  }, `Decision recorded: ${decision.replace('_', ' ')}`)

  const st = statusOf(status)
  const summary = failed.length
    ? `${cap(join(failed.map((c: Obj) => PHRASE[c.key])))} ${failed.length === 1 ? 'misses its limit' : 'miss their limits'}. ${passed.length ? `${cap(join(passed.map((c: Obj) => PHRASE[c.key])))} ${passed.length === 1 ? 'passes' : 'pass'}. ` : ''}${status === 'pending_review' ? 'A reviewer decision is needed before this version can move forward.' : `Reviewed by ${reg?.reviewer}.`}`
    : `${cap(join(passed.map((c: Obj) => PHRASE[c.key])))} are all within policy. ${status === 'pending_review' ? 'The version is ready for sign-off.' : `Reviewed by ${reg?.reviewer}.`}`
  const delta = (cur: number, prev?: number, d = 3, inverse = false) => {
    if (prev == null || cur == null) return null
    const x = cur - prev
    const good = inverse ? x <= 0 : x >= 0
    return <span className={good ? 't-green' : 't-red'}>{x >= 0 ? '+' : '−'}{Math.abs(x).toFixed(d)} vs v{previous!.version}</span>
  }
  const pm = previous?.metrics
  const limit = (k: string) => report.checks.find((c: Obj) => c.key === k)
  const effects: Obj[] = report.feature_effects || []
  const effMax = Math.max(...effects.map((e) => Math.abs(e.value)), 0.01)
  const signedEff = effects[0]?.signed
  const fair = report.fairness
  const groups: Obj[] = fair?.available ? [...fair.groups].sort((a, b) => b.selection_rate - a.selection_rate) : []
  const maxSel = Math.max(...groups.map((g) => g.selection_rate), 0.01)
  const [[tn, fp], [fn, tp]] = m.confusion_matrix
  const events = app.audit.filter((e) => e.model_id === report.model_id || e.model_id === report.model?.dataset_id).slice(0, 5)

  return (
    <>
      <section className={`decision${failed.length ? '' : ' ok'}`}>
        <div className="decision-l">
          {status === 'pending_review'
            ? <Pill tone={failed.length ? 'orange' : 'green'}>{failed.length ? 'Awaiting your decision' : 'Ready for sign-off'}</Pill>
            : <Pill tone={st.tone}>Decision recorded: {st.label}{reg?.reviewer ? ` · ${reg.reviewer}` : ''}</Pill>}
          <h2>{failed.length ? `Review required: ${failed.length} of ${total} checks are outside policy` : `All ${total} checks are within policy`}</h2>
          <p>{summary}</p>
          {failed.map((c: Obj) => (
            <div className="finding" key={c.key}>
              <span className="mono t-accent">{TAG[c.key]}</span><span>{findingText(c, report)}</span>
            </div>
          ))}
          {!failed.length && <div className="finding"><span className="mono t-green">GATE</span><span>{total} of {total} checks clean at threshold {report.threshold.toFixed(2)}</span></div>}
        </div>
        <div className="decision-r">
          <span className="k">Reviewer decision</span>
          <Field label="Reviewer" htmlFor="rv"><input id="rv" className="inp" value={reviewer} onChange={(e) => setReviewer(e.target.value)} /></Field>
          <Field label="Validator note" htmlFor="vn"><textarea id="vn" className="inp" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Approve for pilot only; retrain with more history and re-check calibration." /></Field>
          <div className="row3">
            <Btn onClick={() => decide('needs_changes')} busy={app.busy.review} disabled={reviewer.trim().length < 2}>Needs changes</Btn>
            <Btn kind="danger" onClick={() => decide('rejected')} disabled={app.busy.review || reviewer.trim().length < 2}>Reject</Btn>
            <Btn kind="light" onClick={() => decide('approved')} disabled={app.busy.review || reviewer.trim().length < 2}>Approve</Btn>
          </div>
        </div>
      </section>

      <Band items={[
        { k: 'ROC-AUC', v: f(m.roc_auc), tone: limit('roc_auc')?.status === 'pass' ? undefined : 'amber', sub: delta(m.roc_auc, pm?.roc_auc) || <>Gini {f(m.gini)} · min {limit('roc_auc')?.limit.toFixed(2)}</> },
        { k: 'KS statistic', v: f(m.ks), sub: delta(m.ks, pm?.ks) || <>max gap at score {dot(report.score_distribution.ks_at, 2)}</> },
        { k: 'Brier score', v: f(m.brier_score), tone: limit('brier_score')?.status === 'pass' ? undefined : 'amber', sub: delta(m.brier_score, pm?.brier_score, 3, true) || <>ECE {f(report.expected_calibration_error)} · max {limit('brier_score')?.limit.toFixed(2)}</> },
        { k: 'PR-AUC', v: f(m.pr_auc), sub: delta(m.pr_auc, pm?.pr_auc) || <>default rate {pct(m.default_rate)} of holdout</> },
        { k: 'Gate', v: <>{passed.length}<small>/{total}</small></>, sub: 'checks clean', extra: (
          <div className="gate" aria-label={`${passed.length} of ${total} checks pass`}>
            {report.checks.map((c: Obj) => <i key={c.key} style={{ background: c.status === 'pass' ? 'var(--green)' : 'var(--amber)' }} />)}
          </div>
        ) },
      ]} />

      <div className="grid-2">
        <Card title="ROC curve" note={`holdout n=${m.test_rows} · AUC ${f(m.roc_auc)}`}>
          <RocChart points={report.roc_curve} op={report.operating_point} auc={m.roc_auc}
            compare={previous?.roc_curve} compareLabel={previous ? `v${previous.version} · ${f(previous.metrics.roc_auc)}` : undefined} />
          <div className="chart-foot"><span>true positive rate ↑</span><span>false positive rate →</span></div>
        </Card>
        <Card title="Score separation" note={`KS ${f(m.ks)} @ ${dot(report.score_distribution.ks_at, 2)}`}>
          <ScoreChart dist={report.score_distribution} threshold={report.threshold} />
          <div className="chart-foot" style={{ fontFamily: 'var(--sans)', fontSize: 12 }}>
            <span className="legend">
              <span><i style={{ background: 'var(--blue)' }} />Repaid (n={report.score_distribution.repaid_n})</span>
              <span><i style={{ background: 'var(--accent)' }} />Defaulted (n={report.score_distribution.defaulted_n})</span>
            </span>
            <span className="muted">predicted default probability →</span>
          </div>
        </Card>
      </div>

      <div className="split">
        <div className="col">
          <Card title="Validation checks" note={`limits come from policy ${report.policy?.id || 'MRM-CR-07'}`} noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Check</th><th>Metric</th><th className="r">Value</th><th className="r">Limit</th><th style={{ width: '18%' }}>Margin</th><th>Result</th></tr></thead>
                <tbody>
                  {report.checks.map((c: Obj) => {
                    const ok = c.status === 'pass'
                    return (
                      <tr key={c.key} className={ok ? '' : 'warn'}>
                        <td className="b">{c.name}</td>
                        <td className="m muted">{c.metric}</td>
                        <td className={`m r ${ok ? '' : 't-amber'}`}>{f(c.value)}</td>
                        <td className="m r muted">{c.op === '>=' ? '≥' : '≤'} {c.limit.toFixed(2)}</td>
                        <td><MarginBar value={c.value} limit={c.limit} op={c.op} tone={ok ? 'green' : 'amber'} /></td>
                        <td>{ok ? <Pill tone="green">pass</Pill> : <Pill tone="amber">review</Pill>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid-2">
            <Card title="What drives the score" note={signedEff ? '|coefficient|' : 'importance'} foot={signedEff ? 'Orange raises default risk, blue lowers it. Coefficients are on standardised inputs. The full SHAP view is in the Explainability tab.' : 'Random forest importances are unsigned. The SHAP view in the Explainability tab shows direction.'}>
              <div className="bars">
                {effects.slice(0, 7).map((e) => (
                  <BarRow key={e.feature} label={e.feature} value={Math.abs(e.value)} max={effMax}
                    color={!signedEff || e.value >= 0 ? 'var(--accent)' : 'var(--blue)'}
                    display={signedEff ? signed(e.value) : f(e.value)} valueClass={!signedEff || e.value >= 0 ? 't-accent' : 't-blue'} />
                ))}
              </div>
            </Card>
            <Card title={fair?.available ? `Approval by ${fair.group_column}` : 'Approval by group'} note={fair?.available ? `parity gap ${f(fair.demographic_parity_difference)}` : 'no group column'}
              foot={fair?.available ? `Equal-opportunity gap is ${f(fair.equal_opportunity_difference)} (true-positive rate ${groups.filter((g) => g.true_positive_rate != null).sort((a, b) => b.true_positive_rate - a.true_positive_rate).map((g) => `${g.group} ${dot(g.true_positive_rate, 2)}`).join(', ')}). Small positive counts: read with care.` : 'Choose a group column in the Fairness tab and re-run to see group rates.'}>
              {fair?.available ? (
                <div className="bars">
                  {groups.map((g, i) => (
                    <BarRow key={g.group} label={`${g.group} · n${g.n}`} value={g.selection_rate} max={maxSel * 1.1}
                      color={i === groups.length - 1 ? 'var(--amber)' : 'var(--text-2)'} display={pct(g.selection_rate)} valueClass={i === groups.length - 1 ? 't-amber' : ''} />
                  ))}
                </div>
              ) : <p className="hint">{fair?.reason}</p>}
            </Card>
          </div>

          <div className="grid-2">
            <Card title="Confusion matrix" note={`threshold ${report.threshold.toFixed(2)}`}>
              <div className="cm">
                <span />
                <span className="h">Pred.<br />repaid</span>
                <span className="h">Pred.<br />default</span>
                <span className="rh">Actual<br />repaid</span>
                <div className="cell good"><b>{tn}</b><span>true negative</span></div>
                <div className="cell bad"><b>{fp}</b><span>false positive</span></div>
                <span className="rh">Actual<br />default</span>
                <div className="cell bad"><b>{fn}</b><span>false negative</span></div>
                <div className="cell good"><b>{tp}</b><span>true positive</span></div>
              </div>
            </Card>
            <Card title="Holdout metrics" note={`n=${m.test_rows}`}>
              <dl className="kv" style={{ margin: 0, flex: 1, justifyContent: 'space-between' }}>
                {[
                  ['Accuracy', m.accuracy], ['Precision', m.precision], ['Recall', m.recall], ['F1 score', m.f1],
                  ['PR-AUC', m.pr_auc], ['Train ROC-AUC', m.train_roc_auc],
                ].map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{f(v)}</dd></div>)}
              </dl>
            </Card>
          </div>
        </div>

        <div className="col">
          <Card title="Configuration" note={<a href="#/data">Edit</a>} noteSans>
            <KV rows={[
              { k: 'Target', v: report.target },
              { k: 'Model', v: report.model_type },
              { k: 'Fairness group', v: report.group_column || 'none' },
              { k: 'Time column', v: report.time_column || 'none' },
              { k: 'Split', v: `${Math.round((1 - (report.model?.test_size ?? 0.25)) * 100)} / ${Math.round((report.model?.test_size ?? 0.25) * 100)} · ${report.split_strategy === 'out_of_time' ? 'OOT' : 'random'}` },
              { k: 'OOT cutoff', v: report.cutoff || '—' },
              { k: 'Threshold', v: report.threshold.toFixed(2) },
              { k: 'Class weight', v: report.model?.class_weight || 'balanced' },
              { k: 'Preprocessing', v: 'fit on train only' },
            ]} />
          </Card>
          <Card title="Policy limits" note={app.policy?.id}>
            <KV rows={[
              ...(app.policy?.checks || []).map((c: Obj) => ({ k: c.label, v: `${c.op === '>=' ? '≥' : '≤'} ${c.limit.toFixed(2)}` })),
              ...(app.policy?.screening || []).map((c: Obj) => ({ k: c.label, v: c.value })),
            ]} />
          </Card>
          <Card title="Activity" note={<a href="#/validation/audit">All events</a>} noteSans>
            <ul className="timeline">
              {events.map((e, i) => (
                <li key={e.id}>
                  <span className="node" style={i === 0 ? { borderColor: 'var(--accent)' } : e.action === 'validation_completed' ? { borderColor: 'var(--amber)' } : undefined} />
                  <b>{actionLabel(e)}</b>
                  <span>{clock(e.created_at)} · {e.actor}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <Card title="Limitations of this assessment" note="educational platform, not regulatory certification" noteSans>
        <div className="grid-3" style={{ rowGap: 18 }}>
          {report.limitations.map((l: string) => <p key={l} className="hint" style={{ color: 'var(--muted)', fontSize: 13 }}>{l}</p>)}
        </div>
      </Card>
    </>
  )
}
