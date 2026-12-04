import { useState } from 'react'
import * as api from '../api'
import type { Obj } from '../api'
import { useApp } from '../state'
import { go } from '../components/Shell'
import { Btn, Card, LoadingCard, Skeleton } from '../components/ui'
import { MODEL_LABEL } from '../format'
import { Overview } from './tabs/Overview'
import { Calibration } from './tabs/Calibration'
import { Fairness } from './tabs/Fairness'
import { Explainability } from './tabs/Explainability'
import { RunAudit } from './tabs/RunAudit'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'calibration', label: 'Calibration & stability' },
  { id: 'fairness', label: 'Fairness' },
  { id: 'explainability', label: 'Explainability' },
  { id: 'audit', label: 'Audit log' },
]

export function useExports(report: Obj | null) {
  const app = useApp()
  const json = () => {
    if (!report) return
    api.saveBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `modelguard-${report.run_code || report.model_id}.json`)
    api.logExport(report.model_id, 'json', report.run_code, app.user).then(app.refresh)
    app.toast(`JSON report for ${report.run_code} downloaded`)
  }
  const pdf = () => report && app.task('pdf', async () => {
    const blob = await api.downloadPdf(report.model_id, report.validation_run_id, app.user)
    api.saveBlob(blob, `modelguard-${report.run_code || report.model_id}.pdf`)
    await app.refresh()
  }, `PDF report for ${report.run_code} downloaded`)
  return { json, pdf }
}

export function Validation({ tab = 'overview' }: { tab?: string }) {
  const app = useApp()
  const { report, previous } = app
  const [compare, setCompare] = useState(false)
  const exp = useExports(report)

  if (!app.loaded) return <div className="page"><Skeleton h={40} w="40%" /><LoadingCard title="Loading workspace" lines={6} /></div>
  if (!app.runs.length) return <Onboarding />
  if (!report) return <div className="page"><Skeleton h={14} w="30%" /><Skeleton h={40} w="45%" /><LoadingCard title="Loading validation run" lines={8} height={300} /></div>

  const m = report.model || {}
  const fairFlags = report.fairness?.available
    ? [report.fairness.equal_opportunity_difference > 0.1, (report.fairness.min_ratio_to_best ?? 1) < 0.8].filter(Boolean).length
    : 0
  const tabAudit = app.audit.filter((e) => e.model_id === report.model_id || e.model_id === m.dataset_id).length
  const eyebrow: Record<string, string[]> = {
    overview: [report.run_code, `${m.dataset_name} · ${(m.dataset_rows ?? 0).toLocaleString()} × ${m.dataset_columns}`, `seed ${m.random_state}`, m.cutoff ? `OOT cutoff ${m.cutoff}` : 'random holdout'],
    calibration: [report.run_code, `${m.dataset_name}`, `${report.calibration_bins.length} equal-count bins`, m.cutoff ? `OOT cutoff ${m.cutoff}` : 'random holdout'],
    fairness: [report.run_code, `${m.dataset_name}`, `grouped by ${report.group_column || 'none'}`, `threshold ${report.threshold.toFixed(2)}`],
    explainability: [report.run_code, 'SHAP on the holdout set', 'model-agnostic explainer'],
    audit: [report.run_code, `model ${report.model_id}`, 'append-only SQLite log'],
  }
  const rerun = () => app.validate(report.model_id, report.threshold, report.group_column)

  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow">{eyebrow[tab].map((x, i) => <span key={i}>{i > 0 && <i>· </i>}{x}</span>)}</div>
          <h1>{MODEL_LABEL[report.model_type] || report.model_type}<em>v{report.version}</em></h1>
        </div>
        <div className="ph-actions">
          {tab === 'overview' && previous && (
            <Btn kind={compare ? 'light' : ''} onClick={() => setCompare((c) => !c)} aria-pressed={compare}>
              {compare ? `Comparing with v${previous.version}` : `Compare with v${previous.version}`}
            </Btn>
          )}
          <Btn onClick={exp.json}>Export JSON</Btn>
          <Btn onClick={exp.pdf} busy={app.busy.pdf}>Export PDF</Btn>
          {tab === 'explainability'
            ? <Btn kind="primary" onClick={() => document.getElementById('explain-settings')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Explain new rows</Btn>
            : <Btn kind="primary" onClick={rerun} busy={app.busy.validate}>Re-run validation</Btn>}
        </div>
      </div>

      <nav className="tabs" aria-label="Run sections">
        {TABS.map((t) => (
          <a key={t.id} href={`#/validation/${t.id}`} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined}>
            {t.label}
            {t.id === 'fairness' && fairFlags > 0 && <span className="flag">{fairFlags} flag{fairFlags > 1 ? 's' : ''}</span>}
            {t.id === 'audit' && <span className="cnt">{tabAudit}</span>}
          </a>
        ))}
      </nav>

      {tab === 'overview' && <Overview report={report} previous={compare ? previous : null} />}
      {tab === 'calibration' && <Calibration report={report} />}
      {tab === 'fairness' && <Fairness report={report} />}
      {tab === 'explainability' && <Explainability report={report} />}
      {tab === 'audit' && <RunAudit report={report} />}
    </div>
  )
}

function Onboarding() {
  const app = useApp()
  const [step, setStep] = useState(-1)
  const steps = [
    { t: 'Ingest', d: 'Synthetic credit file · 1,200 loans · 9 columns' },
    { t: 'Train', d: 'Logistic regression · out-of-time split on application_date' },
    { t: 'Validate', d: 'Four policy checks, calibration, KS and fairness by region' },
    { t: 'Review', d: 'Run lands in the queue for your decision' },
  ]
  const run = () => app.runDemoPipeline((i) => setStep(i))
  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow"><span>No validation runs yet</span><i>·</i><span>API {app.health.status === 'ok' ? `connected in ${app.health.ms} ms` : 'not reachable'}</span></div>
          <h1>Model validation<em>workspace</em></h1>
        </div>
        <div className="ph-actions">
          <Btn onClick={() => go('data')}>Upload your own CSV</Btn>
          <Btn kind="primary" onClick={run} busy={app.busy.demo} disabled={app.health.status !== 'ok'}>Run demo pipeline</Btn>
        </div>
      </div>
      <section className="empty-state">
        <div className="l">
          <span className="pill orange" style={{ alignSelf: 'flex-start' }}>Start here</span>
          <h2>Validate a credit-risk model <em>end to end</em>, then decide.</h2>
          <p>ModelGuard trains a reproducible pipeline on your CSV, tests it on held-out loans against policy {app.policy?.id || 'MRM-CR-07'}, and explains what drives each score. Every step is written to an append-only audit log.</p>
          <p>Run the demo pipeline to see a complete validation in about ten seconds, or upload your own binary-target CSV.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <Btn kind="primary" onClick={run} busy={app.busy.demo} disabled={app.health.status !== 'ok'}>Run demo pipeline</Btn>
            <Btn onClick={() => go('data')}>Go to Data &amp; training</Btn>
          </div>
          {app.health.status === 'down' && <p className="t-red" style={{ fontSize: 13 }}>The API at {api.BASE} is not reachable. Start the backend with <span className="mono">uvicorn app.main:app --reload</span> in the backend folder.</p>}
        </div>
        <div className="r">
          <div className="k" style={{ marginBottom: 6 }}>Pipeline</div>
          {steps.map((s, i) => (
            <div key={s.t} className={`pipe-step${step > i || (step === 3 && i === 3) ? ' done' : step === i ? ' run' : ''}`}>
              <span className="n">{step > i ? '✓' : i + 1}</span>
              <div><b>{s.t}</b><span>{s.d}</span></div>
              {step === i && app.busy.demo ? <span className="spin" style={{ color: 'var(--accent)' }} /> : <span />}
            </div>
          ))}
          <div className="gate">
            {(app.policy?.checks || []).map((c: api.Obj) => <div key={c.key}><span>{c.label}</span><b>{c.op === '>=' ? '≥' : '≤'} {c.limit.toFixed(2)}</b></div>)}
          </div>
        </div>
      </section>
      <div className="grid-3">
        {[
          ['Calibration & stability', 'Reliability table across ten equal-count bins, ECE, and KS tests comparing train and holdout features.'],
          ['Fairness', 'Selection and true-positive rates per group, parity and equal-opportunity gaps, with small-sample warnings.'],
          ['Explainability', 'Global SHAP attribution over the holdout and local explanations for the highest, middle and lowest scores.'],
        ].map(([t, d]) => <Card key={t} title={t}><p className="hint">{d}</p></Card>)}
      </div>
    </div>
  )
}
