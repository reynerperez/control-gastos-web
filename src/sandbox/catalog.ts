import { methodTokens, palettes } from '@/constants/webTheme'
export { curves } from '@/constants/webTheme'
import type { PaymentMethodType } from '@/types'
import { getPaymentMethodIcon, getPaymentMethodLabel } from '@/utils/paymentMethod'

export const pages = [
  { id: 'inicio', group: 'Laboratorio', icon: 'sparkles', title: 'Vista general',
    intro: 'Elige un día para consultar su balance o pulsa Semana para volver al total. Los pagos son simulados.' },
  { id: 'navegacion', group: 'Laboratorio', icon: 'swap-horiz', title: 'Barra lateral',
    intro: 'En escritorio, contrae la barra para ampliar el contenido. Prueba Tab y Enter para cambiar de sección y Espacio para expandirla. La app recuerda la preferencia en este navegador. El ejemplo se restablece por separado.' },
  { id: 'interacciones', group: 'Laboratorio', icon: 'options-outline', title: 'Interacciones',
    intro: 'Simula un abono en ambas apariencias. Prueba también Tab, Enter y la preferencia de movimiento reducido del sistema.' },
  { id: 'conciliacion', group: 'Laboratorio', icon: 'card', title: 'Conciliación',
    intro: 'Compara dos cortes ficticios. Marca los gastos que quieras incluir y revisa el resumen sin guardar cambios.' },
  { id: 'graficas', group: 'Laboratorio', icon: 'pie-chart-outline', title: 'Gráficas',
    intro: 'Datos simulados en pesos. Elige una pregunta y explora los valores con el puntero, con las flechas del teclado o en la tabla.' },
  { id: 'colores', group: 'Fundamentos', icon: 'pie-chart-outline', title: 'Colores',
    intro: 'Toca una muestra para copiar su valor. El azul mineral identifica acciones y selecciones. El violeta se reserva para crédito.' },
  { id: 'tipografia', group: 'Fundamentos', icon: 'text-outline', title: 'Tipografía',
    intro: 'Jerarquía actual de títulos, importes, etiquetas y texto de la interfaz.' },
  { id: 'geometria', group: 'Fundamentos', icon: 'square-outline', title: 'Espacio y elevación',
    intro: 'Curvas continuas por tamaño, espaciado y sombras. Las hojas inferiores conservan sus esquinas superiores.' },
  { id: 'identidad', group: 'Fundamentos', icon: 'wallet', title: 'Identidad financiera',
    intro: 'Crédito en violeta y débito en cobre. Cada método conserva su identidad al alternar entre temas.' },
  { id: 'botones', group: 'Componentes', icon: 'add-circle-outline', title: 'Botones',
    intro: 'Compara tamaños, variantes, estados de carga y foco de teclado. Las acciones son simuladas.' },
  { id: 'campos', group: 'Componentes', icon: 'pencil-outline', title: 'Campos y selectores',
    intro: 'Escribe, busca una opción y prueba la validación. Los valores se conservan al alternar de tema.' },
  { id: 'periodos', group: 'Componentes', icon: 'calendar-outline', title: 'Periodos y filtros',
    intro: 'Cambia de mes, aplica un rango y prueba los filtros de Movimientos. El menú de tres puntos simula acciones sin modificar datos.' },
  { id: 'tarjetas', group: 'Componentes', icon: 'card', title: 'Tarjetas y listas',
    intro: 'Revisa la densidad, los importes largos y las filas desplegables.' },
  { id: 'indicadores', group: 'Componentes', icon: 'options-outline', title: 'Indicadores',
    intro: 'Prueba un presupuesto dentro y fuera del límite. Selecciona una categoría en el anillo y vuelve a pulsarla para recuperar el total.' },
  { id: 'superficies', group: 'Componentes', icon: 'open-outline', title: 'Modales y paneles',
    intro: 'El formulario se abre como hoja inferior en móvil. Prueba también el diálogo centrado y el panel lateral.' },
  { id: 'iconos', group: 'Componentes', icon: 'list', title: 'Iconos',
    intro: 'Iconos disponibles en el selector de categorías. Cada muestra usa el componente de la app.' },
] as const

export type Page = typeof pages[number]['id']
export type Scheme = 'light' | 'dark'
export const modes = { both: 'Comparar', light: 'Claro', dark: 'Oscuro' } as const

export function methodPreview(id: PaymentMethodType, scheme: Scheme) {
  const token = methodTokens[id]
  return {
    id, token, label: getPaymentMethodLabel(id), icon: getPaymentMethodIcon(id),
    color: palettes[scheme][token],
  }
}

export const methodsByTheme = (scheme: Scheme) =>
  (Object.keys(methodTokens) as PaymentMethodType[]).map(id => methodPreview(id, scheme))

export const swatches = {
  'Botón principal': ['primaryButton', 'primaryButtonHover', 'primaryButtonPressed', 'onPrimaryButton'],
  Marca: ['brand', 'ink', 'primary', 'primaryDark', 'primaryLight', 'tint'],
  'Resumen': ['balance', 'balanceText', 'incomeCard', 'expenseCard'],
  'Métodos de pago': ['credit', 'creditText', 'creditLight', 'debit'],
  Estados: ['income', 'incomeAccent', 'incomeLight', 'expense', 'expenseAccent', 'expenseLight', 'warning', 'warningText'],
  Superficies: ['background', 'card', 'surfaceHover', 'border', 'borderStrong'],
  Contenido: ['text', 'textSecondary', 'tabIconDefault', 'tabIconSelected', 'white', 'black'],
} as const
