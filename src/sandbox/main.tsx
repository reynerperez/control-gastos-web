import '@fontsource-variable/inter'
import { FeedbackProvider } from '@/components/ui/Feedback'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TamaguiProvider, Theme } from 'tamagui'
import { AppIcon } from '@/components/ui/Icon'
import config from '@/tamagui.config'
import '@/index.css'
import { pages, modes } from './catalog'
import { Gallery } from './Gallery'
import { themeStyles } from '@/constants/webTheme'
import { Review } from './Review'
import './sandbox.css'

const currentPage = () => pages.find(page => page.id === location.hash.slice(1)) ?? pages[0]

export function Sandbox() {
  const [page, setPage] = useState(currentPage)
  const [mode, setMode] = useState<keyof typeof modes>('both')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const change = () => {
      setPage(currentPage())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const groups = [...new Set(pages.map(item => item.group))]
  return (
    <Theme name={mode === 'dark' ? 'dark' : 'light'}>
    <FeedbackProvider>
    <div className="lab">
      <aside>
        <div className="lab-brand">
          <img src="/icon-96.png?v=f1d91ff9" width={38} height={38} alt="" />
          <div>Control de Gastos<small>Design System</small></div>
        </div>
        <nav aria-label="Catálogo">
          {groups.map(group => (
            <div key={group}>
              <h2>{group}</h2>
              {pages.filter(item => item.group === group).map(item => (
                <a key={item.id} href={'#' + item.id} aria-current={page.id === item.id ? 'page' : undefined}>
                  <AppIcon name={item.icon} color="currentColor" size={17} />{item.title}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <select aria-label="Sección del catálogo" value={page.id} onChange={event => { location.hash = event.target.value }}>
          {groups.map(group => (
            <optgroup label={group} key={group}>
              {pages.filter(item => item.group === group).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </optgroup>
          ))}
        </select>
      </aside>
      <main>
        <header>
          <h1>{page.title}</h1>
          <div className="lab-modes" role="group" aria-label="Vista del catálogo">
            {(Object.keys(modes) as (keyof typeof modes)[]).map(key => (
              <button type="button" key={key} aria-pressed={key === mode} onClick={() => setMode(key)}>
                <span className="lab-disc" data-mode={key} />{modes[key]}
              </button>
            ))}
          </div>
          <button className="lab-reset" aria-label="Restablecer ejemplo" title="Restablecer ejemplo"
            onClick={() => setRevision(value => value + 1)}><AppIcon name="refresh" color="currentColor" size={18} /></button>
        </header>
        <div className="lab-content">
          <Gallery key={page.id + revision} page={page.id} mode={mode} />
          <details key={page.id} className="lab-notes">
            <summary>Notas y revisión</summary>
            <p>{page.intro}</p>
            <Review page={page.id} />
          </details>
        </div>
      </main>
    </div>
    </FeedbackProvider>
    </Theme>
  )
}

// Entrada de Vite independiente. No se montan los proveedores de sesión ni de datos.
if (import.meta.env.DEV) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <TamaguiProvider config={config} defaultTheme="dark">
        <Theme name="dark">
          <style>{themeStyles}</style>
          <Sandbox />
          <div id="sheet-root" />
        </Theme>
      </TamaguiProvider>
    </StrictMode>
  )
}
