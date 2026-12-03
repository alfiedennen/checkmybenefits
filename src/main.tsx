import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './App.css'

const PrivacyNotice = lazy(() =>
  import('./components/shared/PrivacyNotice.tsx').then((m) => ({ default: m.PrivacyNotice }))
)

const path = window.location.pathname
const isPrivacyNotice = path === '/privacy' || path === '/privacy/'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrivacyNotice ? (
      <Suspense fallback={null}>
        <PrivacyNotice />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
