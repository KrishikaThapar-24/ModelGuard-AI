import type { Obj } from '../../api'
import { Band, Bar, Card, KV, Pill } from '../../components/ui'
import { CalibrationChart } from '../../components/charts'
import { dot, f, f0 } from '../../format'

export function Calibration({ report }: { report: Obj }) {
  const m = report.metrics
  const bins: Obj[] = report.calibration_bins
  const tests: Obj[] = report.distribution_tests?.comparisons || []
  const over = bins.filter((b) => b.gap > 0).length
  const under = bins.length - over
  const brier = report.checks.find((c: Obj) => c.key === 'brier_score')
  const gap = report.checks.find((c: Obj) => c.key === 'auc_gap')
  const ks = tests.filter((t) => t.test === 'two_sample_KS')
  const maxKs = Math.max(...ks.map((t) => t.statistic || 0), 0.01)
  const nTrain = report.model?.train_rows || 0, nTest = m.test_rows
  // Critical value of the two-sample KS statistic at alpha 0.05.
  const crit = nTrain && nTest ? 1.358 * Math.sqrt((nTrain + nTest) / (nTrain * nTest)) : null
  const scale = Math.max(maxKs, crit || 0) * 1.25
  const shifted = report.features_shifted
  const ece = report.expected_calibration_error
  const meanPred = m.mean_predicted, obs = m.default_rate
  const cats = tests.filter((t) => t.test.startsWith('chi'))
  const weights = report.model?.class_weight === 'balanced'

  const insights = [
    over === bins.length
      ? { b: 'Over-prediction.', t: `Predicted risk is above the observed default rate in all ${bins.length} bins.` }
      : under === bins.length
        ? { b: 'Under-prediction.', t: `Predicted risk is below the observed default rate in all ${bins.length} bins.` }
        : { b: 'Mixed calibration.', t: `${over} bins over-predict and ${under} under-predict; ECE is ${f(ece)}.` },
    weights && meanPred > obs * 1.5
      ? { b: 'Likely cause.', t: 'Balanced class weights push scores upward. Consider recalibrating before using scores as probabilities.' }
      : { b: 'Scale check.', t: `Mean predicted ${f(meanPred)} against observed ${f(obs)}. ${Math.abs(meanPred - obs) < 0.03 ? 'The overall level is close.' : 'The overall level is off; recalibration may help.'}` },
    shifted === 0
      ? { b: 'No input drift.', t: 'Train and holdout features look alike, so any weakness is not a data shift.' }
      : { b: `${shifted} shifted feature${shifted > 1 ? 's' : ''}.`, t: 'Holdout inputs differ from training at p < 0.05. Inspect those columns before trusting holdout metrics.' },
    { b: gap?.status === 'pass' ? 'Stable ranking.' : 'Unstable ranking.', t: `Train ROC-AUC ${f(m.train_roc_auc)} vs holdout ${f(m.roc_auc)}; the gap of ${f(m.auc_gap)} is ${gap?.status === 'pass' ? 'within' : 'outside'} the ${gap?.limit.toFixed(2)} limit.` },
  ]

  return (
    <>
      <Band items={[
        { k: 'Expected calib. error', v: f(ece), tone: ece > 0.1 ? 'red' : ece > 0.05 ? 'amber' : 'green', sub: `mean gap across ${bins.length} bins` },
        { k: 'Brier score', v: f(m.brier_score), tone: brier?.status === 'pass' ? undefined : 'amber', sub: `limit ${brier?.limit.toFixed(2)} · ${brier?.status === 'pass' ? 'pass' : 'review'}` },
        { k: 'Train / holdout AUC', v: <>{f(m.train_roc_auc)}<small> / {f(m.roc_auc)}</small></>, sub: `gap ${f(m.auc_gap)} · limit ${gap?.limit.toFixed(2)} · ${gap?.status === 'pass' ? 'pass' : 'review'}` },
        { k: 'Features shifted', v: <>{shifted}<small>/{tests.length}</small></>, tone: shifted ? 'amber' : 'green', sub: 'KS and chi-square tests at p < 0.05' },
      ]} />

      <div className="grid-2">
        <Card title="Calibration curve" note={`${bins.length} equal-count bins · ${bins[0]?.n ?? 0} loans each`}>
          <CalibrationChart bins={bins} />
          <div className="chart-foot"><span>observed default rate ↑</span><span>mean predicted probability →</span></div>
          <div className="minis">
            <div className="mini"><b className={over === bins.length || under === bins.length ? 't-red' : ''}>{Math.max(over, under)} / {bins.length}</b><span>bins {over >= under ? 'over' : 'under'}-predicted</span></div>
            <div className="mini"><b>{f(meanPred)}</b><span>mean predicted</span></div>
            <div className="mini"><b>{f(obs)}</b><span>observed default rate</span></div>
          </div>
        </Card>
        <Card title="Reliability table" note={`ECE ${f(ece)}`} className="flush">
          <div className="tbl-wrap">
            <table className="t">
              <thead><tr><th>Bin</th><th className="r">Predicted</th><th className="r">Observed</th><th className="r">Gap</th><th className="r">Defaults</th></tr></thead>
              <tbody>
                {bins.map((b) => (
                  <tr key={b.bin}>
                    <td className="m">{b.bin}</td>
                    <td className="m r">{f(b.mean_predicted)}</td>
                    <td className="m r">{f(b.observed_rate)}</td>
                    <td className={`m r ${Math.abs(b.gap) > 0.4 ? 't-red' : Math.abs(b.gap) > 0.1 ? 't-amber' : 't-green'}`}>{b.gap >= 0 ? '' : '−'}{f(Math.abs(b.gap))}</td>
                    <td className="m r muted">{b.defaults} / {b.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="split">
        <div className="col">
          <Card title="Train vs holdout distribution tests" note="two-sample KS for numeric features, chi-square for categories" noteSans className="flush"
            foot={cats.length ? 'Categorical inputs are compared with a chi-square homogeneity test. Tests are sensitive to sample size and multiple comparisons.' : 'This model has no categorical inputs, so no chi-square homogeneity rows appear. They are listed automatically when categorical features exist. Tests are sensitive to sample size and multiple comparisons.'}>
            <div className="tbl-wrap">
              <table className="t">
                <thead><tr><th>Feature</th><th>Test</th><th className="r">Statistic</th><th className="r">P-value</th><th>Shift</th></tr></thead>
                <tbody>
                  {tests.map((t) => (
                    <tr key={t.feature}>
                      <td className="b">{t.feature}</td>
                      <td className="m muted">{t.test}</td>
                      <td className="m r">{f(t.statistic)}</td>
                      <td className="m r">{f(t.p_value)}</td>
                      <td>{t.p_value == null ? <Pill tone="grey">n/a</Pill> : t.p_value < 0.05 ? <Pill tone="amber">shift</Pill> : <Pill tone="green">none detected</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {ks.length > 0 && (
            <Card title="KS statistic by feature" note={crit ? `critical value ${f(crit)} at α = 0.05` : 'two-sample KS'}>
              <div className="bars">
                {ks.map((t) => (
                  <div className="bar-row" key={t.feature}>
                    <span className="lbl">{t.feature}</span>
                    <Bar value={t.statistic} max={scale} color={crit && t.statistic > crit ? 'var(--amber)' : 'var(--green)'} mark={crit ?? undefined} thick />
                    <span className="val">{dot(t.statistic)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        <div className="col">
          <Card title={report.split_strategy === 'out_of_time' ? 'Out-of-time split' : 'Holdout split'} note={report.split_strategy === 'out_of_time' ? 'chronological' : 'stratified random'}>
            <KV rows={[
              { k: 'Time column', v: report.time_column || 'none' },
              { k: 'Cutoff', v: report.cutoff || '—' },
              { k: 'Train rows', v: `${f0(nTrain)}${report.cutoff ? ' (earlier)' : ''}` },
              { k: 'Holdout rows', v: `${f0(nTest)}${report.cutoff ? ' (later)' : ''}` },
              { k: 'Train default rate', v: f(report.model?.target_rate_train) },
              { k: 'Holdout default rate', v: f(report.model?.target_rate_test) },
              { k: 'Holdout ROC-AUC', v: f(m.roc_auc) },
              { k: 'Holdout PR-AUC', v: f(m.pr_auc) },
            ]} />
          </Card>
          <Card title="What this tells a reviewer">
            <ul className="bullets">{insights.map((x) => <li key={x.b}><b>{x.b}</b> {x.t}</li>)}</ul>
          </Card>
        </div>
      </div>
    </>
  )
}
