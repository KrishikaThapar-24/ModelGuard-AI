import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import * as api from './api'
import type { Obj } from './api'

type Toast = { id: number; text: string; kind: 'ok' | 'err' }
type Health = { status: 'checking' | 'ok' | 'down'; ms?: number; libs?: Obj; version?: string }

type Ctx = {
  user: string
  setUser: (n: string) => void
  health: Health
  policy: Obj | null
  datasets: Obj[]
  registry: Obj[]
  runs: Obj[]
  audit: Obj[]
  loaded: boolean
  currentRunId: number | null
  selectRun: (id: number) => void
  report: Obj | null
  reportLoading: boolean
  previous: Obj | null
  datasetId: string | null
  setDatasetId: (id: string) => void
  explanations: Record<string, Obj>
  setExplanation: (model_id: string, e: Obj) => void
  busy: Record<string, boolean>
  task: <T>(key: string, fn: () => Promise<T>, ok?: string) => Promise<T | undefined>
  toast: (text: string, kind?: 'ok' | 'err') => void
  toasts: Toast[]
  dismiss: (id: number) => void
  refresh: () => Promise<void>
  validate: (model_id: string, threshold: number, group: string | null) => Promise<Obj | undefined>
  runDemoPipeline: (onStep?: (i: number) => void) => Promise<void>
}

const C = createContext<Ctx | null>(null)
export const useApp = () => {
  const v = useContext(C)
  if (!v) throw new Error('useApp outside provider')
  return v
}

const read = (k: string, d: string) => { try { return localStorage.getItem(k) || d } catch { return d } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState(() => read('mg.user', 'K. Thapar'))
  const [health, setHealth] = useState<Health>({ status: 'checking' })
  const [policy, setPolicy] = useState<Obj | null>(null)
  const [datasets, setDatasets] = useState<Obj[]>([])
  const [registry, setRegistry] = useState<Obj[]>([])
  const [runs, setRuns] = useState<Obj[]>([])
  const [audit, setAudit] = useState<Obj[]>([])
  const [loaded, setLoaded] = useState(false)
  const [currentRunId, setCurrentRunId] = useState<number | null>(() => Number(read('mg.run', '')) || null)
  const [report, setReport] = useState<Obj | null>(null)
  const [previous, setPrevious] = useState<Obj | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [datasetId, setDatasetIdState] = useState<string | null>(() => read('mg.dataset', '') || null)
  const [explanations, setExplanations] = useState<Record<string, Obj>>({})
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [toasts, setToasts] = useState<Toast[]>([])
  const reportCache = useRef<Record<number, Obj>>({})
  const seq = useRef(0)

  const toast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = ++seq.current
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 4200)
  }, [])
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))

  const task = useCallback(async <T,>(key: string, fn: () => Promise<T>, ok?: string) => {
    setBusy((b) => ({ ...b, [key]: true }))
    try {
      const r = await fn()
      if (ok) toast(ok)
      return r
    } catch (e: any) {
      toast(e?.message === 'Failed to fetch' ? `Cannot reach the API at ${api.BASE}. Is the backend running?` : e?.message || 'Something went wrong', 'err')
      return undefined
    } finally {
      setBusy((b) => ({ ...b, [key]: false }))
    }
  }, [toast])

  const setUser = (n: string) => { setUserState(n); write('mg.user', n) }
  const setDatasetId = (id: string) => { setDatasetIdState(id); write('mg.dataset', id) }
  const selectRun = (id: number) => { setCurrentRunId(id); write('mg.run', String(id)) }
  const setExplanation = (id: string, e: Obj) => setExplanations((x) => ({ ...x, [id]: e }))

  const ping = useCallback(async () => {
    try {
      const h = await api.health()
      setHealth({ status: 'ok', ms: h.ms, libs: h.data.libraries, version: h.data.version })
      return true
    } catch {
      setHealth({ status: 'down' })
      return false
    }
  }, [])

  const refresh = useCallback(async () => {
    const ok = await ping()
    if (!ok) { setLoaded(true); return }
    const [p, d, r, v, a] = await Promise.allSettled([api.getPolicy(), api.getDatasets(), api.getRegistry(), api.getRuns(), api.getAudit()])
    if (p.status === 'fulfilled') setPolicy(p.value)
    if (d.status === 'fulfilled') {
      setDatasets(d.value)
      setDatasetIdState((cur) => (cur && d.value.some((x) => x.dataset_id === cur) ? cur : d.value[0]?.dataset_id ?? null))
    }
    if (r.status === 'fulfilled') setRegistry(r.value)
    if (v.status === 'fulfilled') {
      setRuns(v.value)
      setCurrentRunId((cur) => (cur && v.value.some((x) => x.id === cur) ? cur : v.value.length ? v.value[v.value.length - 1].id : null))
    }
    if (a.status === 'fulfilled') setAudit(a.value)
    setLoaded(true)
  }, [ping])

  useEffect(() => {
    refresh()
    const t = setInterval(ping, 30000)
    return () => clearInterval(t)
  }, [refresh, ping])

  // Load the full report for the selected run (and the previous run of the same model type for comparison).
  useEffect(() => {
    if (!currentRunId) { setReport(null); return }
    let live = true
    const load = async (id: number) => reportCache.current[id] || (reportCache.current[id] = await api.getRun(id))
    setReportLoading(!reportCache.current[currentRunId])
    load(currentRunId)
      .then(async (r) => {
        if (!live) return
        setReport(r)
        setReportLoading(false)
        const cur = runs.find((x) => x.id === currentRunId)
        const prior = [...runs].reverse().find((x) => x.id < currentRunId && x.model_id !== r.model_id &&
          (x.meta?.model_type || x.model_type) === r.model_type && x.model_version < (cur?.model_version ?? r.version))
        if (prior) {
          try { const p = await load(prior.id); if (live) setPrevious(p) } catch { if (live) setPrevious(null) }
        } else setPrevious(null)
      })
      .catch((e) => { if (live) { setReportLoading(false); setReport(null); toast(e.message, 'err') } })
    return () => { live = false }
  }, [currentRunId, runs, toast])

  const validate = useCallback(async (model_id: string, threshold: number, group: string | null) => {
    const r = await task('validate', () => api.validateModel(model_id, threshold, group, user))
    if (r) {
      reportCache.current[r.validation_run_id] = r
      await refresh()
      selectRun(r.validation_run_id)
      toast(`${r.run_code} saved · ${r.validation_findings} finding${r.validation_findings === 1 ? '' : 's'}`)
    }
    return r
  }, [task, user, refresh, toast])

  const runDemoPipeline = useCallback(async (onStep?: (i: number) => void) => {
    await task('demo', async () => {
      onStep?.(0)
      const file = await api.getDemoFile()
      const ds = await api.uploadDataset(file, 'default', 'region', 'application_date', user)
      setDatasetId(ds.dataset_id)
      onStep?.(1)
      const m = await api.trainModel({ dataset_id: ds.dataset_id, model_type: 'logistic_regression', test_size: 0.25, random_state: 42, time_column: 'application_date', group_column: 'region', actor: user })
      onStep?.(2)
      const r = await api.validateModel(m.model_id, 0.5, 'region', user)
      reportCache.current[r.validation_run_id] = r
      onStep?.(3)
      await refresh()
      selectRun(r.validation_run_id)
      toast(`Demo pipeline complete · ${r.run_code}`)
    })
  }, [task, user, refresh, toast])

  const value = useMemo<Ctx>(() => ({
    user, setUser, health, policy, datasets, registry, runs, audit, loaded,
    currentRunId, selectRun, report, reportLoading, previous, datasetId, setDatasetId,
    explanations, setExplanation, busy, task, toast, toasts, dismiss, refresh, validate, runDemoPipeline,
  }), [user, health, policy, datasets, registry, runs, audit, loaded, currentRunId, report, reportLoading, previous, datasetId, explanations, busy, task, toast, toasts, refresh, validate, runDemoPipeline])

  return <C.Provider value={value}>{children}</C.Provider>
}
