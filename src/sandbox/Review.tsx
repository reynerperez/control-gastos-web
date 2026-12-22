import { useState } from 'react'
import type { Page } from './catalog'

const stages = ['Pendiente', 'En diseño', 'En revisión', 'Aprobado', 'Implementado']
const observations: Partial<Record<Page, string>> = {
  interacciones: 'El aviso aparece después de confirmar. Con movimiento reducido se conservan el foco, el color y el resultado.',
  inicio: 'Azul mineral para acciones y selección, salvia para ingresos y coral para gastos.',
  identidad: 'El color del método se conserva aunque cambie el estado de pago.',
  campos: 'El icono del selector conserva el color del método de pago.',
  superficies: 'Los diálogos usan curvas completas y las hojas móviles conservan su recorte superior.',
  periodos: 'Al volver a abrir el selector se recuperan las fechas aplicadas. Escape descarta los cambios pendientes.',
  indicadores: 'En cero, el anillo conserva el borde del tema activo y no ofrece segmentos vacíos.',
}

export function Review({ page }: { page: Page }) {
  const key = 'cg:sandbox:estado:' + page
  const [stage, setStage] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      if (saved && stages.includes(saved)) return saved
    } catch { /* El catálogo también funciona sin almacenamiento. */ }
    return stages[0]
  })
  const [temporary, setTemporary] = useState(false)

  return <div className="lab-review">
    <label>
      Estado
      <select value={stage} onChange={event => {
        const next = event.target.value
        setStage(next)
        try {
          localStorage.setItem(key, next)
          setTemporary(false)
        } catch { setTemporary(true) }
      }}>
        {stages.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <small role="status">{temporary ? 'No se pudo guardar el estado.' : 'Solo en este navegador'}</small>
    {observations[page] && <span>{observations[page]}</span>}
  </div>
}
