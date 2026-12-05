// Typed client for the ModelGuard FastAPI backend.
export const BASE: string = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8000'

export type Obj = Record<string, any>

async function parse<T = any>(res: Response): Promise<T> {
  let data: any = null
  try { data = await res.json() } catch { /* non-JSON */ }
  if (!res.ok) {
    const detail = data?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d: any) => d.msg).join('; ') : `Request failed (${res.status})`)
  }
  return data as T
}

const json = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export async function health(): Promise<{ ms: number; data: Obj }> {
  const t = performance.now()
  const data = await parse(await fetch(`${BASE}/api/health`))
  return { ms: Math.round(performance.now() - t), data }
}
export const getPolicy = async () => parse(await fetch(`${BASE}/api/policy`))
export const getDatasets = async (): Promise<Obj[]> => parse(await fetch(`${BASE}/api/datasets`))
export const getDataset = async (id: string) => parse(await fetch(`${BASE}/api/datasets/${id}`))
export const getRegistry = async (): Promise<Obj[]> => parse(await fetch(`${BASE}/api/registry`))
export const getRuns = async (): Promise<Obj[]> => parse(await fetch(`${BASE}/api/validation-history?limit=500`))
export const getRun = async (id: number) => parse(await fetch(`${BASE}/api/runs/${id}`))
export const getAudit = async (model_id?: string): Promise<Obj[]> =>
  parse(await fetch(`${BASE}/api/audit${model_id ? `?model_id=${encodeURIComponent(model_id)}` : '?limit=500'}`))
export const getModelCard = async (id: string) => parse(await fetch(`${BASE}/api/models/${id}`))

export async function getDemoFile(): Promise<File> {
  const r = await fetch(`${BASE}/api/demo-data`)
  if (!r.ok) throw new Error('Could not download the demo dataset')
  return new File([await r.blob()], 'credit_demo.csv', { type: 'text/csv' })
}

export async function uploadDataset(file: File, target: string, group: string, time: string, actor: string) {
  const f = new FormData()
  f.append('file', file)
  if (target) f.append('target', target)
  if (group) f.append('group_column', group)
  if (time) f.append('time_column', time)
  f.append('actor', actor)
  return parse(await fetch(`${BASE}/api/datasets`, { method: 'POST', body: f }))
}

export async function trainModel(p: { dataset_id: string; model_type: string; test_size: number; random_state: number; time_column: string; group_column: string; target?: string; actor: string }) {
  return parse(await fetch(`${BASE}/api/train`, json({ ...p, time_column: p.time_column || null })))
}

export async function validateModel(model_id: string, threshold: number, group_column: string | null, actor: string) {
  return parse(await fetch(`${BASE}/api/validate`, json({ model_id, threshold, group_column: group_column || null, actor })))
}

export async function explainModel(model_id: string, rows: number, selection: string, background: string) {
  const q = new URLSearchParams({ rows: String(rows), selection, background })
  return parse(await fetch(`${BASE}/api/models/${model_id}/explain?${q}`))
}

export async function submitReview(model_id: string, reviewer: string, decision: string, notes: string) {
  return parse(await fetch(`${BASE}/api/models/${model_id}/review`, json({ reviewer, decision, notes })))
}

export async function runDrift(reference: File, current: File, actor: string) {
  const f = new FormData()
  f.append('reference', reference)
  f.append('current', current)
  f.append('actor', actor)
  return parse(await fetch(`${BASE}/api/drift`, { method: 'POST', body: f }))
}

export async function downloadPdf(model_id: string, run_id: number | undefined, actor: string) {
  const q = new URLSearchParams({ actor })
  if (run_id) q.set('run_id', String(run_id))
  const r = await fetch(`${BASE}/api/reports/${model_id}/pdf?${q}`, { method: 'POST' })
  if (!r.ok) throw new Error('PDF export failed')
  return r.blob()
}

export async function logExport(model_id: string, kind: string, run: string, actor: string) {
  const q = new URLSearchParams({ model_id, kind, run, actor })
  try { await fetch(`${BASE}/api/audit/export?${q}`, { method: 'POST' }) } catch { /* best effort */ }
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}