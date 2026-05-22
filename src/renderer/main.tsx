import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import * as Sentry from '@sentry/electron/renderer'
import App from './App'

// Import fonts locally (bundled, no external requests)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'

import './styles/globals.css'

// Initialize Sentry for the renderer process only when a DSN is configured.
// Skipping init entirely avoids noisy sentry-ipc:// fetch errors in dev.
if (import.meta.env.VITE_SENTRY_DSN) {
  try {
    Sentry.init({})
  } catch {
    // Sentry init may fail — safe to ignore
  }
}

// Error boundary that catches unhandled React errors and shows a fallback UI.
// When Sentry is active, errors are automatically captured via the global handler.
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (import.meta.env.DEV) console.error('[ErrorBoundary] Uncaught error:', error, info)
    try {
      Sentry.captureException(error)
    } catch {
      // Sentry may not be initialized
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground">
          <div className="max-w-md space-y-4 text-center">
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">
              An unexpected error occurred. The error has been reported.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Reload App
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// Use HashRouter for Electron (file:// protocol support)
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </ErrorBoundary>
  </React.StrictMode>
)
