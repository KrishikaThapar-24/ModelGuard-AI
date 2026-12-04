export const f = (v: any, d = 3) => (v === null || v === undefined || Number.isNaN(v) ? '—' : typeof v === 'number' ? v.toFixed(d) : String(v))
export const f0 = (v: any) => (typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : '—')
export const pct = (v: any, d = 1) => (typeof v === 'number' ? `${(v * 100).toFixed(d)}%` : '—')
/** ".629" style: drop the leading zero for compact tables. */
export const dot = (v: any, d = 3) => (typeof v === 'number' ? (v < 0 ? '-' : '') + Math.abs(v).toFixed(d).replace(/^0/, '') : '—')
export const signed = (v: any, d = 2) => (typeof v === 'number' ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}` : '—')

export const MODEL_LABEL: Record<string, string> = { logistic_regression: 'Logistic regression', random_forest: 'Random forest' }
export const MODEL_SHORT: Record<string, string> = { logistic_regression: 'LogReg', random_forest: 'RForest' }

export const STATUS: Record<string, { label: string; tone: string }> = {
  pending_review: { label: 'review', tone: 'amber' },
  approved: { label: 'approved', tone: 'green' },
  rejected: { label: 'rejected', tone: 'red' },
  needs_changes: { label: 'needs changes', tone: 'amber' },
}
export const statusOf = (s?: string) => STATUS[s || 'pending_review'] || { label: s || '—', tone: 'grey' }

export function ago(iso?: string) {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}
export function agoLong(iso?: string) {
  const a = ago(iso)
  if (a === 'now' || a === '—') return a === 'now' ? 'just now' : a
  const n = parseInt(a)
  const unit = a.endsWith('m') ? 'minute' : a.endsWith('h') ? 'hour' : 'day'
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`
}
export function clock(iso?: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  const today = new Date()
  const same = d.toDateString() === today.toDateString()
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  return same ? hm : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${hm}`
}
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'MG'

export const ACTION_LABEL: Record<string, string> = {
  dataset_ingested: 'Dataset ingested',
  model_trained: 'Model trained',
  validation_completed: 'Validation run',
  sent_to_review: 'Sent to review',
  review_submitted: 'Review submitted',
  report_exported: 'Report exported',
  drift_compared: 'Drift compared',
}
export function actionLabel(e: Record<string, any>) {
  if (e.action === 'review_submitted') {
    const m = /decision=(\w+)/.exec(e.details || '')
    if (m) return `Review: ${m[1].replace('_', ' ')}`
  }
  return ACTION_LABEL[e.action] || e.action
}
export function auditDetails(e: Record<string, any>) {
  if (e.action === 'review_submitted') {
    const m = /notes=(.*)$/s.exec(e.details || '')
    return (m && m[1].trim()) || 'No notes'
  }
  return e.details || ''
}

export const short = (s: string, n = 16) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s)

export const dur = (sec?: number) => (typeof sec !== 'number' ? '—' : sec < 0.1 ? `${Math.max(1, Math.round(sec * 1000))} ms` : `${sec.toFixed(sec < 10 ? 2 : 1)} s`)
