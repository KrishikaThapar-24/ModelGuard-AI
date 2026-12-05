import { useEffect, useState } from 'react'
import * as api from '../api'
import type { Obj } from '../api'
import { useApp } from '../state'
import { go } from '../components/Shell'
import { Band, BarRow, Btn, Card, DropZone, Field, KV, LoadingCard, Pill, Seg } from '../components/ui'
import { dur, f, f0, MODEL_LABEL, MODEL_SHORT, pct, short, statusOf } from '../format'

const ROLE: Record<string, { l: string; t: string }> = {
  target: { l: 'target', t: 'orange' }, fairness_group: { l: 'fairness group', t: 'blue' }, time_column: { l: 'time column', t: 'blue' }, feature: { l: 'feature', t: 'grey' }, excluded: { l: 'not used', t: 'red' },
}

function range(c: Obj) {
  if (c.type === 'date') return `${c.min} – ${c.max}`
  if (c.categories) return c.categories.join(' · ')
  if (c.positive_rate != null) return `${c.min} – ${c.max} · ${pct(c.positive_rate)} positive`
  const d = c.type === 'integer' ? 0 : c.max <= 1 ? 2 : c.max > 1000 ? 0 : 1
  const n = (v: number) => (Math.abs(v) >= 1000 ? f0(v) : v.toFixed(d))
  const mean = Math.abs(c.mean) >= 1000 ? f0(c.mean) : c.mean.toFixed(Math.abs(c.mean) < 10 ? 2 : 1)
  return `${n(c.min)} – ${n(c.max)} · mean ${mean}`
}

export function DataTraining() {
  const app = useApp()
  const [detail, setDetail] = useState<Obj | null>(null)
  const [target, setTarget] = useState('default')
  const [group, setGroup] = useState('region')
  const [time, setTime] = useState('application_date')
  const [modelType, setModelType] = useState('logistic_regression')
  const [share, setShare] = useState('25')
  const [seed, setSeed] = useState('42')

  useEffect(() => {
    if (!app.datasetId) { setDetail(null); return }
    let live = true
    api.getDataset(app.datasetId).then((d) => {
      if (!live) return
      setDetail(d)
      setTarget(d.target || 'default'); setGroup(d.group_column || ''); setTime(d.time_column || '')
    }).catch(() => live && setDetail(null))
    return () => { live = false }
  }, [app.datasetId])

  const ingest = (file: File) => app.task('ingest', async () => {
    // Read the header so settings from a previous dataset are only sent when this file has those columns.
    const first = (await file.slice(0, 65536).text()).split(/\r?\n/)[0] || ''
    const header = first.split(',').map((h) => h.trim().replace(/^"|"$/g, ''))
    const keep = (c: string) => (c && header.includes(c) ? c : '')
    const r = await api.uploadDataset(file, keep(target.trim()), keep(group.trim()), keep(time.trim()), app.user)
    app.setDatasetId(r.dataset_id)
    setDetail(r)
    await app.refresh()
    const tr = r.profile?.target_rate
    app.toast(`Target: ${r.target}${r.profile?.positive_label && r.profile.positive_label !== '1' ? ` (positive = "${r.profile.positive_label}")` : ''}${typeof tr === 'number' ? ` · ${(tr * 100).toFixed(1)}% positive` : ''}. Change it in Training setup if needed.`)
  }, `${file.name} profiled`)

  const useDemo = () => app.task('ingest', async () => {
    const file = await api.getDemoFile()
    setTarget('default'); setGroup('region'); setTime('application_date')
    const r = await api.uploadDataset(file, 'default', 'region', 'application_date', app.user)
    app.setDatasetId(r.dataset_id)
    setDetail(r)
    await app.refresh()
  }, 'Demo dataset ingested and profiled')

  const train = () => detail && app.task('train', async () => {
    const m = await api.trainModel({
      dataset_id: detail.dataset_id, model_type: modelType, test_size: Math.min(0.4, Math.max(0.1, Number(share) / 100 || 0.25)),
      random_state: Number(seed) || 42, time_column: time.trim(), group_column: group.trim(), target: target.trim(), actor: app.user,
    })
    app.toast(`${MODEL_LABEL[m.model_type]} v${m.version} trained in ${dur(m.train_seconds)}. Validating…`)
    const r = await app.validate(m.model_id, 0.5, group.trim() || null)
    api.getDataset(detail.dataset_id).then(setDetail).catch(() => {})
    if (r) go('validation/overview')
  })

  const downloadDemo = () => app.task('dl', async () => api.saveBlob(await api.getDemoFile(), 'credit_demo.csv'))

  const models = app.registry.filter((m) => m.dataset_id === app.datasetId)
  const latest = models[0]
  const lm = latest?.meta
  const prof = detail?.profile
  const cols: Obj[] = prof?.column_profile || []
  const colNames = cols.map((c) => c.name)

  const setup = (
    <Card title="Training setup" note="POST train">
      <Field label="Target column" htmlFor="tc">
        {colNames.length ? <select id="tc" className="inp" value={target} onChange={(e) => setTarget(e.target.value)}>{colNames.map((c) => <option key={c}>{c}</option>)}</select>
          : <input id="tc" className="inp" value={target} onChange={(e) => setTarget(e.target.value)} />}
      </Field>
      <Field label="Fairness group" htmlFor="gcol">
        {colNames.length ? <select id="gcol" className="inp" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">none</option>{colNames.filter((c) => c !== target).map((c) => <option key={c}>{c}</option>)}</select>
          : <input id="gcol" className="inp" value={group} onChange={(e) => setGroup(e.target.value)} />}
      </Field>
      <Field label="Time column" htmlFor="tcol">
        {colNames.length ? <select id="tcol" className="inp" value={time} onChange={(e) => setTime(e.target.value)}><option value="">none (random split)</option>{colNames.filter((c) => c !== target).map((c) => <option key={c}>{c}</option>)}</select>
          : <input id="tcol" className="inp" value={time} onChange={(e) => setTime(e.target.value)} />}
      </Field>
      <div className="field"><span className="k">Model</span>
        <Seg label="Model" value={modelType} onChange={setModelType} options={[{ v: 'logistic_regression', l: <>Logistic<br />regression</> }, { v: 'random_forest', l: 'Random forest' }]} />
      </div>
      <div className="grid-2" style={{ gap: 10 }}>
        <Field label="Holdout share %" htmlFor="hs"><input id="hs" className="inp" type="number" min={10} max={40} value={share} onChange={(e) => setShare(e.target.value)} /></Field>
        <Field label="Random seed" htmlFor="rs"><input id="rs" className="inp" type="number" value={seed} onChange={(e) => setSeed(e.target.value)} /></Field>
      </div>
      {prof && (() => {
        const used = cols.filter((c) => c.name !== target && c.name !== group && c.name !== time && !c.excluded)
        const hold = Math.round(prof.rows * (Math.min(40, Math.max(10, Number(share) || 25)) / 100))
        const skipped = cols.filter((c) => c.excluded && c.name !== target && c.name !== group && c.name !== time).map((c) => c.name)
        return <KV rows={[
          { k: 'Features used', v: `${used.length} of ${cols.length - 1}` },
          { k: 'Left out', v: skipped.length ? short(skipped.join(', '), 26) : 'none' },
          { k: 'Train / holdout', v: `${f0(prof.rows - hold)} / ${f0(hold)}` },
        ]} />
      })()}
      <p className="hint">With a time column the holdout is the latest {share || 25}% of rows. Without one it is a stratified random split. Validation runs automatically after training.</p>
      <Btn kind="primary" onClick={train} busy={app.busy.train || app.busy.validate} disabled={!detail}>{app.busy.validate ? 'Validating…' : 'Train model'}</Btn>
    </Card>
  )
  const upload = (
    <Card title="Upload dataset" note="CSV">
      <DropZone onFile={ingest} compact />
      {app.busy.ingest && <p className="hint"><span className="spin" style={{ display: 'inline-block', verticalAlign: -2, marginRight: 6 }} />Profiling…</p>}
      <p className="hint">The target column is detected automatically. Any column with two values works (0/1, Yes/No, Good/Bad). Change it in Training setup below.</p>
      <KV rows={[
        { k: 'Format', v: 'CSV · header row' },
        { k: 'Target', v: 'any two values' },
        { k: 'Features', v: 'numeric or categorical' },
        { k: 'Time column', v: 'optional · ISO dates' },
        { k: 'Missing values', v: 'imputed on train only' },
      ]} />
    </Card>
  )

  return (
    <div className="page">
      <div className="ph">
        <div className="ph-text">
          <div className="eyebrow"><span>Step 1 and 2</span><i>·</i><span>ingest a CSV, then train a reproducible pipeline</span></div>
          <h1>Data &amp; training</h1>
        </div>
        <div className="ph-actions">
          <Btn onClick={downloadDemo} busy={app.busy.dl}>Download demo CSV</Btn>
          <Btn kind="primary" onClick={useDemo} busy={app.busy.ingest}>Use demo dataset</Btn>
        </div>
      </div>

      <div className="steps">
        <div className="step"><span className="k">1 · Ingest</span><b>{detail?.filename || 'No dataset yet'}</b>{detail ? <Pill tone="green">profiled</Pill> : <Pill tone="grey">waiting</Pill>}</div>
        <div className="step"><span className="k">2 · Configure</span><b>{[target && 'Target', group && 'group', time && 'time'].filter(Boolean).join(', ') || 'Choose columns'}</b>{detail ? <Pill tone="green">set</Pill> : <Pill tone="grey">waiting</Pill>}</div>
        <div className="step"><span className="k">3 · Train</span><b>{lm ? `${MODEL_SHORT[lm.model_type]} v${lm.version} in ${dur(lm.train_seconds)}` : 'Not trained'}</b>{lm ? <Pill tone="green">trained</Pill> : <Pill tone="grey">waiting</Pill>}</div>
        <div className="step"><span className="k">4 · Validate</span><b>{latest?.latest_run ? `${latest.latest_findings} finding${latest.latest_findings === 1 ? '' : 's'}` : 'Not validated'}</b>
          {latest?.latest_run ? <Pill tone={statusOf(latest.status).tone}>{statusOf(latest.status).label}</Pill> : <Pill tone="grey">waiting</Pill>}</div>
      </div>

      {!detail ? (
        app.datasetId ? <LoadingCard title="Loading dataset" lines={6} /> : (
          <div className="split">
            <Card title="Start with a dataset" note="binary credit-risk CSV" noteSans>
              <p className="hint" style={{ fontSize: 14 }}>Upload any CSV with a header row and a 0/1 target column, or ingest the synthetic demo file of 1,200 loans. ModelGuard profiles every column, then trains a pipeline whose preprocessing is fitted on training rows only.</p>
              <ul className="bullets">
                <li><b>Target.</b> Binary, encoded 0 and 1, where 1 is the risk event.</li>
                <li><b>Fairness group.</b> Optional. Excluded from model inputs, used only to compare outcomes.</li>
                <li><b>Time column.</b> Optional. Enables a chronological out-of-time holdout.</li>
                <li><b>Everything else.</b> Numeric columns are imputed and scaled; text columns are one-hot encoded.</li>
              </ul>
              <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}><Btn kind="primary" onClick={useDemo} busy={app.busy.ingest}>Use demo dataset</Btn><Btn onClick={downloadDemo}>Download demo CSV</Btn></div>
            </Card>
            <div className="col">{upload}{setup}</div>
          </div>
        )
      ) : (
        <>
          <Band items={[
            { k: 'Rows', v: f0(prof.rows), sub: lm ? `${f0(lm.train_rows)} train · ${f0(lm.test_rows)} holdout` : 'not split yet' },
            { k: 'Columns', v: prof.columns, sub: `${prof.numeric_columns.length} numeric · ${prof.categorical_columns.length} categorical` },
            { k: 'Missing cells', v: f0(prof.missing_cells), tone: prof.missing_cells ? 'amber' : 'green', sub: `${prof.missing_percent.toFixed(1)}% of all cells` },
            { k: 'Duplicate rows', v: f0(prof.duplicate_rows), tone: prof.duplicate_rows ? 'amber' : 'green', sub: 'exact matches' },
            { k: 'Target rate', v: pct(prof.target_rate), sub: `${f0(prof.target_positives)} of ${f0(prof.rows)} rows${prof.positive_label && prof.positive_label !== '1' ? ` are “${prof.positive_label}”` : ''}` },
          ]} />

          <div className="split">
            <div className="col">
              <Card title="Column profile" note="roles come from the training setup" noteSans className="flush">
                <div className="tbl-wrap">
                  <table className="t">
                    <thead><tr><th>Column</th><th>Type</th><th>Role</th><th className="r">Missing</th><th className="r">Unique</th><th>Range</th></tr></thead>
                    <tbody>
                      {cols.map((c) => {
                        const role = c.name === target ? 'target' : c.name === group ? 'fairness_group' : c.name === time ? 'time_column' : c.excluded ? 'excluded' : 'feature'
                        return (
                          <tr key={c.name} className={role === 'target' ? 'warn' : ''}>
                            <td className="b">{c.name}</td>
                            <td className="m muted">{c.type}</td>
                            <td title={role === 'excluded' ? `Left out of the model: ${c.excluded}` : c.note || ''}><Pill tone={ROLE[role].t} plain={role === 'feature'}>{role === 'excluded' ? `not used · ${c.excluded}` : ROLE[role].l}</Pill></td>
                            <td className={`m r ${c.missing ? 't-amber' : ''}`}>{c.missing}</td>
                            <td className="m r">{f0(c.unique)}</td>
                            <td className="m muted" style={{ fontSize: 14 }}>{range(c)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
              {lm ? (
                <div className="grid-2">
                  <Card title="Target balance by split" note={lm.cutoff ? `cutoff ${lm.cutoff}` : 'stratified'}
                    foot={lm.target_rate_test > lm.target_rate_train * 1.15 ? 'The holdout has more positives than the training window, which is why chronological testing matters.' : 'Target rates are similar across splits.'}>
                    <div className="bars">
                      <BarRow label="All rows" value={lm.target_rate_all} max={Math.max(lm.target_rate_all, lm.target_rate_train, lm.target_rate_test) * 1.2} color="var(--accent)" display={pct(lm.target_rate_all)} />
                      <BarRow label={`Train · n${lm.train_rows}`} value={lm.target_rate_train} max={Math.max(lm.target_rate_all, lm.target_rate_train, lm.target_rate_test) * 1.2} color="var(--blue)" display={pct(lm.target_rate_train)} />
                      <BarRow label={`Holdout · n${lm.test_rows}`} value={lm.target_rate_test} max={Math.max(lm.target_rate_all, lm.target_rate_train, lm.target_rate_test) * 1.2} color="var(--amber)" display={pct(lm.target_rate_test)} valueClass="t-amber" />
                    </div>
                  </Card>
                  <Card title="Pipeline" note="fitted on training rows only" noteSans>
                    <dl className="kv" style={{ margin: 0 }}>
                      {lm.pipeline_steps.map((s: Obj, i: number) => <div key={i}><dt>{i + 1} · {s.step}</dt><dd>{s.detail}</dd></div>)}
                    </dl>
                  </Card>
                </div>
              ) : (
                <Card title="Next: train a model" note="step 3" foot="Training takes a second or two. Validation runs straight after and opens the Overview.">
                  <p className="hint" style={{ fontSize: 14 }}>The dataset is profiled. Pick a model in Training setup and press Train model. Inputs exclude the target, the fairness group and the time column.</p>
                </Card>
              )}
              <Card title="Trained models" note={<a href="#/registry">Open registry</a>} noteSans className="flush">
                {models.length ? (
                  <div className="tbl-wrap">
                    <table className="t">
                      <thead><tr><th>Model</th><th>Split</th><th className="r">Train / holdout</th><th className="r">Fit time</th><th className="r">ROC-AUC</th><th>Status</th></tr></thead>
                      <tbody>
                        {models.slice(0, 8).map((m) => {
                          const st = statusOf(m.status)
                          return (
                            <tr key={m.model_id} className="click" onClick={() => { const r = [...app.runs].reverse().find((x) => x.model_id === m.model_id); if (r) { app.selectRun(r.id); go('validation/overview') } else go('registry') }}>
                              <td className="nw"><b style={{ color: 'var(--text)' }}>{MODEL_LABEL[m.model_type]} v{m.version}</b><div className="mono faint" style={{ fontSize: 13 }}>{m.model_id}</div></td>
                              <td className="m muted nw">{m.split_strategy === 'out_of_time' ? 'out-of-time' : 'random'}</td>
                              <td className="m r">{m.meta?.train_rows} / {m.meta?.test_rows}</td>
                              <td className="m r muted">{dur(m.meta?.train_seconds)}</td>
                              <td className={`m r ${m.latest_metrics?.roc_auc < 0.65 ? 't-amber' : ''}`}>{f(m.latest_metrics?.roc_auc)}</td>
                              <td className="nw"><Pill tone={st.tone}>{st.label}</Pill></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="hint" style={{ padding: '16px 18px' }}>No models trained on this dataset yet. Use Training setup to fit the first one.</p>}
              </Card>
            </div>
            <div className="col">
              {upload}
              {setup}
            </div>
          </div>
        </>
      )}
    </div>
  )
}