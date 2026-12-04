import { useEffect, useState } from 'react'
import { getDataset } from '../../api'
import type { Obj } from '../../api'
import { useApp } from '../../state'
import { Band, BarRow, Btn, Card, Chips, Field, Pill } from '../../components/ui'
import { dot, f, pct } from '../../format'

export function Fairness({ report }: { report: Obj }) {
  const app = useApp()
  const fair = report.fairness
  const ds = app.datasets.find((d) => d.dataset_id === report.model?.dataset_id)
  const [cols, setCols] = useState<string[]>([])
  const [group, setGroup] = useState(report.group_column || '')
  const [thr, setThr] = useState(String(report.threshold))
  useEffect(() => { setGroup(report.group_column || ''); setThr(String(report.threshold)) }, [report.validation_run_id])
  useEffect(() => {
    if (!ds) return
    getDataset(ds.dataset_id).then((d) => {
      const prof: Obj[] = d.profile.column_profile
      setCols(prof.filter((c) => c.role !== 'target' && c.unique <= 20).map((c) => c.name))
    }).catch(() => setCols([]))
  }, [ds?.dataset_id])

  const settings = (
    <Card title="Fairness settings" note="re-run to apply" id="fair-settings">
      <Field label="Group column" htmlFor="gc">
        <select id="gc" className="inp" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">none</option>
          {(cols.length ? cols : [report.group_column].filter(Boolean)).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Decision threshold" htmlFor="th"><input id="th" className="inp" type="number" step="0.01" min="0.01" max="0.99" value={thr} onChange={(e) => setThr(e.target.value)} /></Field>
      <div className="field"><span className="k">Compared on</span><Chips label="Compared on" value="holdout" onChange={() => {}} options={[{ v: 'holdout', l: `holdout n=${report.metrics.test_rows}` }]} /></div>
      <Btn kind="primary" busy={app.busy.validate} onClick={() => {
        const t = Math.min(0.99, Math.max(0.01, Number(thr) || 0.5))
        app.validate(report.model_id, t, group || null)
      }}>Re-run fairness check</Btn>
      <p className="hint">A new validation run is stored with these settings, so the comparison stays reproducible.</p>
    </Card>
  )

  if (!fair?.available) {
    return (
      <div className="split">
        <Card title="No fairness group selected"><p className="hint">{fair?.reason} Pick a column such as region, then re-run. The group column is never used as a model input; it is only used to compare outcomes.</p></Card>
        <div className="col">{settings}</div>
      </div>
    )
  }

  const g: Obj[] = fair.groups
  const bySel = [...g].sort((a, b) => b.selection_rate - a.selection_rate)
  const byTpr = [...g].filter((x) => x.true_positive_rate != null).sort((a, b) => b.true_positive_rate - a.true_positive_rate)
  const best = bySel[0], worst = bySel[bySel.length - 1]
  const tBest = byTpr[0], tWorst = byTpr[byTpr.length - 1]
  const smallest = [...g].sort((a, b) => a.positive_support - b.positive_support)[0]
  const maxSel = Math.max(...g.map((x) => x.selection_rate), 0.01)
  const selScale = Math.ceil(maxSel * 10) / 10 + 0.1
  const maxDef = Math.max(...g.map((x) => x.positive_support), 1)
  const gc = fair.group_column
  const eodTone = fair.equal_opportunity_difference > 0.1 ? 'red' : 'green'
  const dpTone = fair.demographic_parity_difference > 0.1 ? 'red' : fair.demographic_parity_difference > 0.05 ? 'amber' : 'green'

  return (
    <>
      <Band items={[
        { k: 'Demographic parity diff.', v: f(fair.demographic_parity_difference), tone: dpTone, sub: `${best.group} ${pct(best.selection_rate)} vs ${worst.group} ${pct(worst.selection_rate)}` },
        { k: 'Equal opportunity diff.', v: f(fair.equal_opportunity_difference), tone: eodTone, sub: tBest && tWorst ? `TPR ${tBest.group} ${dot(tBest.true_positive_rate, 2)} vs ${tWorst.group} ${dot(tWorst.true_positive_rate, 2)}` : 'needs defaults in two groups' },
        { k: 'Groups compared', v: g.length, sub: g.map((x) => x.group).sort().join(', ') },
        { k: 'Smallest positive count', v: smallest.positive_support, tone: smallest.positive_support < 10 ? 'amber' : undefined, sub: `${smallest.group}: ${smallest.positive_support} actual defaults` },
      ]} />

      <div className="grid-2">
        <Card title={`Selection rate by ${gc}`} note="share flagged as default risk"
          foot={`Parity difference = highest minus lowest selection rate = ${f(fair.demographic_parity_difference)}. Lowest ratio to best group is ${f(fair.min_ratio_to_best, 2)} (four-fifths guide: 0.80).`}>
          <div className="bars">
            {bySel.map((x, i) => (
              <BarRow key={x.group} label={`${x.group} · n${x.n}`} value={x.selection_rate} max={selScale}
                color={i === bySel.length - 1 ? 'var(--amber)' : 'var(--text-2)'} display={pct(x.selection_rate)} valueClass={i === bySel.length - 1 ? 't-amber' : ''} />
            ))}
          </div>
          <div className="axis"><span>0%</span><span>{Math.round(selScale * 50)}%</span><span>{Math.round(selScale * 100)}%</span></div>
        </Card>
        <Card title={`True positive rate by ${gc}`} note="defaults correctly flagged"
          foot={`Equal opportunity difference = highest minus lowest TPR = ${f(fair.equal_opportunity_difference)}.`}>
          <div className="bars">
            {byTpr.map((x) => {
              const low = tWorst && x.true_positive_rate === tWorst.true_positive_rate && byTpr.length > 1
              return <BarRow key={x.group} label={`${x.group} · ${x.positive_support} default${x.positive_support === 1 ? '' : 's'}`} value={x.true_positive_rate} max={1}
                color={low ? 'var(--red)' : 'var(--text-2)'} display={f(x.true_positive_rate, 2)} valueClass={low ? 't-red' : ''} />
            })}
          </div>
          <div className="axis"><span>0</span><span>0.5</span><span>1.0</span></div>
        </Card>
      </div>

      <Card title="Group metrics" note="ratio is each group's selection rate divided by the highest group's" noteSans className="flush">
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>{gc}</th><th className="r">Loans</th><th className="r">Flagged</th><th className="r">Selection</th><th className="r">Ratio to best</th><th className="r">TPR</th><th className="r">Defaults</th></tr></thead>
                <tbody>
                  {[...g].sort((a, b) => a.group.localeCompare(b.group)).map((x) => (
                    <tr key={x.group}>
                      <td className="b">{x.group}</td>
                      <td className="m r">{x.n}</td>
                      <td className="m r">{x.flagged}</td>
                      <td className="m r">{pct(x.selection_rate)}</td>
                      <td className={`m r ${x.ratio_to_best < 0.8 ? 't-red' : x.ratio_to_best < 0.9 ? 't-amber' : ''}`}>{f(x.ratio_to_best, 2)}</td>
                      <td className={`m r ${tWorst && x.true_positive_rate === tWorst.true_positive_rate && byTpr.length > 1 ? 't-red' : ''}`}>{f(x.true_positive_rate, 2)}</td>
                      <td className={`m r ${x.positive_support < 5 ? 't-amber' : ''}`}>{x.positive_support}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
      <div className="grid-3">
        {settings}
          <Card title={`Actual defaults per ${gc}`} note="evidence behind each TPR"
            foot={`With ${smallest.positive_support} actual default${smallest.positive_support === 1 ? '' : 's'} in ${smallest.group}, one more caught case moves its TPR by ${smallest.positive_support ? (1 / smallest.positive_support).toFixed(2) : '—'}. Treat TPR gaps as signals to investigate, not conclusions.`}>
            <div className="bars">
              {[...g].sort((a, b) => b.positive_support - a.positive_support).map((x) => (
                <BarRow key={x.group} label={x.group} value={x.positive_support} max={maxDef}
                  color={x.positive_support < 5 ? 'var(--amber)' : 'var(--blue)'} display={x.positive_support} valueClass={x.positive_support < 5 ? 't-amber' : ''} />
              ))}
            </div>
          </Card>
          <Card title="Read with care">
            <ul className="bullets">
              <li><b>Descriptive only.</b> Group selection, sample sizes, context and applicable law all matter.</li>
              <li><b>Not legal compliance.</b> These numbers do not establish or rule out disparate impact.</li>
              <li><b>One attribute.</b> Only <span className="mono">{gc}</span> is compared, and it may stand in for others.</li>
              <li><b>Small groups.</b> Rates built on few defaults swing widely between runs.</li>
            </ul>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 'auto' }}>
              <Pill tone={dpTone}>parity {f(fair.demographic_parity_difference)}</Pill>
              <Pill tone={eodTone}>opportunity {f(fair.equal_opportunity_difference)}</Pill>
            </div>
          </Card>
      </div>
    </>
  )
}
