import { useEffect, useState } from 'react'
import { AppProvider } from './state'
import { Route, Shell } from './components/Shell'
import { Validation } from './pages/Validation'
import { DataTraining } from './pages/DataTraining'
import { Drift } from './pages/Drift'
import { Registry } from './pages/Registry'
import { Reports } from './pages/Reports'

const TABS = ['overview', 'calibration', 'fairness', 'explainability', 'audit']
const PAGES = ['validation', 'data', 'drift', 'registry', 'reports']

function parse(): Route {
  const [page, tab] = window.location.hash.replace(/^#\/?/, '').split('/')
  if (!PAGES.includes(page)) return { page: 'validation', tab: 'overview' }
  return { page, tab: page === 'validation' ? (TABS.includes(tab) ? tab : 'overview') : undefined }
}

export default function App() {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo({ top: 0 }) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return (
    <AppProvider>
      <Shell route={route}>
        {route.page === 'validation' && <Validation tab={route.tab} />}
        {route.page === 'data' && <DataTraining />}
        {route.page === 'drift' && <Drift />}
        {route.page === 'registry' && <Registry />}
        {route.page === 'reports' && <Reports />}
      </Shell>
    </AppProvider>
  )
}
