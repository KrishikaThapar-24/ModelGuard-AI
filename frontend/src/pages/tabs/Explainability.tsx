import { useEffect, useState } from 'react'
import * as api from '../../api'
import type { Obj } from '../../api'
import { useApp } from '../../state'
import { Band, BarRow, Btn, Card, Chips, Field, LoadingCard, Pill, Skeleton } from '../../components/ui'
import { Diverge } from '../../components/charts'
import { dot, f, f0, pct, short, signed } from '../../format'

const SHORT: Record<string, string> = { credit_utilization: 'utilization', late_payments_12m: 'late pmts', employment_years: 'employment', annual_income: 'income' }
const fmtVal = (k: string, v: any) => (typeof v !== 'number' ? String(v) : Math.abs(v) >= 1000 ? f0(v) : Number.isInteger(v) ? String(v) : v.toFixed(2))

export function Explainability({ report }: { report: Obj }) {
  const app = useApp()
  const key = report.model_id
  const exp = app.explanations[key]
  const [rows, setRows] = useState('3')
  const [background, setBackground] = useState('median')
  const [selection, setSelection] = useState('extremes')

  const compute = () => app.task('explain', async () => {
    const r = await api.explainModel(key, Math.max(1, Math.min(12, Number(rows) || 3)), selection, background)
    app.setExplanation(key, r)
  })
  useEffect(() => { if (!exp && !app.busy.explain) compute() }, [key])

  const settings = (
    <Card title="Explain settings" note="GET explain" id="explain-settings">
      <Field label="Rows to explain" htmlFor="rx"><input id="rx" className="inp" type="number" min={1} max={12} value={rows} onChange={(e) => setRows(e.target.value)} /></Field>
      <Field label="Background sample" htmlFor="bg">
        <select id="bg" className="inp" value={background} onChange={(e) => setBackground(e.target.value)}>
          <option value="median">Training set median</option>
          <option value="sample">60-row training sample</option>
        </select>
      </Field>
      <div className="field"><span className="k">Row selection</span>
        <Chips label="Row selection" value={selection} onChange={setSelection} options={[{ v: 'extremes', l: 'extremes' }, { v: 'random', l: 'random' }, { v: 'misclassified', l: 'misclassified' }]} />
      </div>
      <Btn kind="primary" onClick={compute} busy={app.busy.explain}>{app.busy.explain ? 'Computing SHAP…' : 'Recompute SHAP'}</Btn>
      {exp && <p className="hint">Last run: {exp.rows_explained} rows · {exp.global_rows} holdout rows for global view · {exp.seconds}s</p>}
    </Card>
  )

  if (!exp) {
    return (
      <>
        <section className="band" style={{ ['--n' as any]: 4 }}>
          {['Top driver', 'Top two drivers', 'Rows explained', 'Average score'].map((k) => <div key={k}><span className="k">{k}</span><Skeleton h={30} w="60%" /><Skeleton h={10} w="80%" /></div>)}
        </section>
        <div className="split">
          <div className="col"><LoadingCard title="Global feature attribution" lines={7} height={240} /><LoadingCard title="Feature summary" lines={6} /></div>
          <div className="col">{settings}<Card title="How to read it"><p className="hint">SHAP is computed over the holdout set with a model-agnostic permutation explainer. This usually takes a few seconds.</p></Card></div>
        </div>
      </>
    )
  }

  const gi: Obj[] = exp.global_importance
  const maxG = Math.max(...gi.map((g) => g.mean_abs_shap), 0.0001)
  const top2 = (gi[0]?.share || 0) + (gi[1]?.share || 0)
  const signedModel = gi.some((g) => g.coefficient != null)
  const local: Obj[] = exp.local_explanations
  const cols = Math.min(3, local.length)

  return (
    <>
      <Band items={[
        { k: 'Top driver', v: gi[0]?.feature, text: true, sub: `${pct(gi[0]?.share, 0)} of total attribution` },
        { k: 'Top two drivers', v: pct(top2, 0), sub: `${gi[0]?.feature?.split('_')[0]} and ${gi[1]?.feature?.split('_')[0]}` },
        { k: 'Rows explained', v: exp.rows_explained, sub: exp.selection === 'extremes' ? 'highest, middle and lowest score' : exp.selection === 'random' ? 'random holdout rows' : 'misclassified at 0.50, most confident first' },
        { k: 'Average score', v: f(exp.base_value), sub: `base value of the explainer (${exp.background})` },
      ]} />

      <div className="split">
        <div className="col">
          <Card title="Global feature attribution" note={`mean |SHAP| over ${exp.global_rows} holdout rows`}
            foot="Average size of each feature's push on a prediction, regardless of direction.">
            <div className="bars">
              {gi.map((g) => <BarRow key={g.feature} label={g.feature} value={g.mean_abs_shap} max={maxG} color="var(--accent)" display={dot(g.mean_abs_shap)} />)}
            </div>
          </Card>
          <Card title="Feature summary" note={signedModel ? 'attribution joined with model coefficients' : 'attribution joined with forest importances'} noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Feature</th><th className="r">Mean |SHAP|</th><th className="r">Share</th><th className="r">{signedModel ? 'Coefficient' : 'Importance'}</th><th>Effect on risk</th></tr></thead>
                <tbody>
                  {gi.map((g) => {
                    const dir = g.coefficient != null ? g.coefficient : g.mean_shap
                    const up = dir >= 0
                    return (
                      <tr key={g.feature}>
                        <td className="b">{g.feature}</td>
                        <td className="m r">{f(g.mean_abs_shap)}</td>
                        <td className="m r">{pct(g.share)}</td>
                        <td className={`m r ${g.coefficient != null ? (up ? 't-accent' : 't-blue') : ''}`}>{g.coefficient != null ? signed(g.coefficient) : f(g.importance)}</td>
                        <td>{up ? <Pill tone="red">raises</Pill> : <Pill tone="blue">lowers</Pill>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
        <div className="col">
          {settings}
          <Card title="How to read it">
            <ul className="bullets">
              <li><b>Orange bars</b> push a score toward default. <b>Blue bars</b> push it away.</li>
              <li><b>Global view</b> shows what the model leans on overall.</li>
              <li><b>Local view</b> explains one loan, so a reviewer can check the story makes sense.</li>
              <li><b>Not causal.</b> Attribution describes the model, not the world.</li>
            </ul>
          </Card>
        </div>
      </div>

      <div className="grid-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {local.map((r) => {
          const risk = r.prediction
          const tone = risk >= 0.6 ? 'red' : risk >= 0.35 ? 'amber' : 'green'
          const contrib: Obj[] = r.contributions
          const mx = Math.max(...contrib.map((c) => Math.abs(c.shap_value)), 0.0001)
          const facts = Object.entries(r.values).slice(0, 4).map(([k, v]) => `${(SHORT[k] || k).split('_')[0]} ${fmtVal(k, v)}`).join(' · ')
          return (
            <Card key={r.row} title={`Row ${r.row}`} note={<Pill tone={tone}>{pct(risk)} default risk</Pill>}
              foot={<span className="mono" style={{ fontSize: 11.5 }}>{facts} · base {f(r.base_value)} · actual {r.actual ? 'default' : 'repaid'}</span>}>
              <div className="bars" style={{ gap: 11 }}>
                {contrib.map((c) => (
                  <div className="local-row" key={c.feature}>
                    <span className="lbl" title={c.feature}>{short(SHORT[c.feature] || c.feature, 14)}</span>
                    <Diverge value={c.shap_value} max={mx} />
                    <span className={`val ${c.shap_value >= 0 ? 't-accent' : 't-blue'}`}>{c.shap_value >= 0 ? '+' : '−'}{dot(Math.abs(c.shap_value), 2)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )
        })}
      </div>
    </>
  )
}
