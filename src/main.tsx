import React, { Component, type ErrorInfo, type ReactNode } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error('SONORA startup error:', error)
  }

  render() {
    if (this.state.error) {
      return <main style={{ minHeight: '100vh', padding: '48px 24px', background: '#090a0f', color: '#f4f2fb', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ color: '#a18aff' }}>SONORA</h1>
        <h2>No se pudo iniciar la aplicación</h2>
        <p>La biblioteca local no se ha borrado. Recarga la página para volver a intentarlo.</p>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#c4b8ff', fontSize: 13 }}>{this.state.error}</pre>
        <button onClick={() => window.location.reload()} style={{ padding: '12px 18px', border: 0, borderRadius: 8, background: '#8064ec', color: 'white' }}>Recargar SONORA</button>
      </main>
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let refreshing = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return
    refreshing = true
    window.location.reload()
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(registration => registration.update())
      .catch(() => undefined)
  })
}
