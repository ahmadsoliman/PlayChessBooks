// SPDX-License-Identifier: GPL-3.0-or-later
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { startAuth } from './lib/auth'
import { startChunkReload } from './lib/chunkReload'
import { startErrorReports } from './lib/errorReport'
import { registerServiceWorker } from './lib/serviceWorker'
import { initTheme } from './lib/theme'

startErrorReports()
if (import.meta.env.PROD) startChunkReload()
registerServiceWorker()
initTheme()
void startAuth()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
