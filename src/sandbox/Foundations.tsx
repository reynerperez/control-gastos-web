import { useState } from 'react'
import { Text, YStack } from 'tamagui'
import { CategoryIcon } from '@/components/ui/CategoryIcon'
import { AppIcon, ICON_OPTIONS } from '@/components/ui/Icon'
import { radius, spacing } from '@/constants/theme'
import { shadow, TYPO } from '@/constants/ui'
import { palettes } from '@/constants/webTheme'
import { curves, methodsByTheme, swatches, type Page, type Scheme } from './catalog'

const samples: Record<keyof typeof TYPO, string> = {
  screenTitle: 'Resumen', section: 'Mis tarjetas', cardTitle: 'Crédito personal',
  body: 'El pago vence mañana', bodyStrong: 'Mínimo cubierto', caption: '15 de diciembre',
  micro: 'Actualizado hoy', label: 'Saldo pendiente', amount: '$1,250.00', amountLarge: '$24,860.50',
}

export function Foundations({ page, scheme }: { page: Page; scheme: Scheme }) {
  const [message, setMessage] = useState('')
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Copiado · ' + value)
    } catch {
      setMessage('Copia manualmente el valor ' + value)
    }
  }
  switch (page) {
    case 'colores':
      return <>
        <div role="status" className="lab-caption">{message || 'Token y valor hexadecimal'}</div>
        {Object.entries(swatches).map(([label, names]) => (
          <section key={label}>
            <h3>{label}</h3>
            {names.map(name => {
              const value = palettes[scheme][name]
              return <button key={name} className="lab-line lab-swatch" onClick={() => void copy(value)}
                aria-label={`Copiar ${name} ${value}`}>
                <i style={{ backgroundColor: value }} />
                <code>${name}</code><code>{value}</code>
              </button>
            })}
          </section>
        ))}
      </>
    case 'tipografia':
      return <section>
        {(Object.keys(TYPO) as (keyof typeof TYPO)[]).map(key => (
          <div key={key} className="lab-specimen">
            <code>{key} · {TYPO[key].fontSize}px · {TYPO[key].fontWeight}</code>
            <Text {...TYPO[key]} color="$text">{samples[key]}</Text>
          </div>
        ))}
      </section>
    case 'geometria':
      return <>
        <section><h3>Squircle por tamaño</h3>
          <div className="lab-curves">
            {Object.entries(curves).map(([key, { label, px }]) => (
              <div key={key} className="lab-curve" data-curve={key}>
                <b>{label} · {px} px</b>
              </div>
            ))}
          </div>
        </section>
        <section><h3>Espaciado</h3>
          {Object.entries(spacing).map(([key, value]) => (
            <div className="lab-line" key={key}>
              <code>$space.{key}</code><i className="lab-size" style={{ width: value }} /><code>{value}px</code>
            </div>
          ))}
        </section>
        <section><h3>Radios originales</h3>
          <div className="lab-tiles">{Object.entries(radius).map(([key, value]) => (
            <div key={key}><i className="lab-radius" style={{ borderRadius: value }} /><code>{key} · {value}</code></div>
          ))}</div>
        </section>
        <section><h3>Sombras</h3>
          <div className="lab-tiles">{Object.entries(shadow).map(([key, style]) => (
            <YStack key={key} {...style} padding="$md" backgroundColor="$card" borderRadius="$md"><code>{key}</code></YStack>
          ))}</div>
        </section>
      </>
    case 'identidad':
      return <>
        <section><h3>Métodos de pago</h3>
          {methodsByTheme(scheme).map(method => <div className="lab-line" key={method.id}>
            <CategoryIcon icon={method.icon} color={method.color} size={38} />
            <div><b>{method.label}</b><small>${method.token}</small></div>
            <code>{method.color}</code>
          </div>)}
        </section>
        <section><h3>Estados por tema</h3>
          {(['income', 'expense', 'warning'] as const).map((key, index) => (
            <div key={key} className="lab-line">
              <Text color={`$${key}`} fontWeight="700">{['Ingreso', 'Gasto', 'Aviso'][index]}</Text>
              <code>${key}</code>
            </div>
          ))}
        </section>
      </>
    case 'iconos':
      return <div className="lab-tiles">{ICON_OPTIONS.map(name => (
        <div key={name}><AppIcon name={name} size={24} color="currentColor" /><code>{name}</code></div>
      ))}</div>
  }
}
