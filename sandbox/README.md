# Catálogo de desarrollo

Con Vite activo, abre [el sandbox](http://localhost:5173/sandbox/).
Esta entrada HTML vive fuera de la aplicación. El build habitual de Vite solo incluye la entrada principal.

- En [Barra lateral](http://localhost:5173/sandbox/#navegacion), selecciona Calendario y pulsa el icono de panel junto a la marca. Comprueba que ambos temas conservan la selección y el acceso a Ajustes. Pasa el cursor por cada icono para ver su nombre. Con Tab, enfoca «Expandir barra lateral» y pulsa Espacio. La app guarda la preferencia en el navegador y el ejemplo usa un estado independiente. En móvil se mantiene la navegación inferior.
- En [Interacciones](http://localhost:5173/sandbox/#interacciones), prueba un abono, la liquidación y el detalle desplegable con teclado y puntero. Repite con movimiento reducido. La [guía de componentes](../README.md#interacciones-y-confirmaciones) explica cómo reutilizar cada patrón.
- En [Periodos y filtros](http://localhost:5173/sandbox/#periodos), prueba `MonthSelector` y `PeriodPickerModal` con un rango entre años. Vuelve a abrirlo y cancela con Escape. `MovementFilterOptions` refleja la selección al instante. Prueba Pendientes y luego Ingresos para comprobar que se limpia el filtro incompatible. `ActionsMenu` agrupa acciones secundarias y omite las deshabilitadas al navegar con flechas.
- En [Indicadores](http://localhost:5173/sandbox/#indicadores), prueba `DonutChart` con Tab y Enter o Espacio. Una segunda activación recupera el total. Lleva el presupuesto a cero para revisar la pista vacía en los dos temas.
- Usa el enlace de cada sección para compartir un ejemplo, como [Botones](http://localhost:5173/sandbox/#botones).
- En **Comparar**, los controles de ambos temas comparten el estado del ejemplo. Restablecer vuelve a los datos iniciales.
- El estado de revisión de cada sección se almacena únicamente en el navegador. Cambiarlo no modifica tokens, componentes ni datos de la aplicación.
- Registra nuevas secciones en `src/sandbox/catalog.ts` y monta sus ejemplos en `Gallery.tsx` o `Foundations.tsx`. Usa componentes reales, sin sesión ni proveedores de datos.
- Anota diferencias detectadas en `Review.tsx`. Los ajustes visuales experimentales se mantienen en el sandbox hasta su aprobación.

## Ayuda del estado de pago

En [Interacciones](http://localhost:5173/sandbox/#interacciones), compara los dos temas. Prueba «Por pagar», liquida el corte y repite con «Pagado». El ejemplo usa el mismo `PaymentStatus` que las tarjetas de Pagos.

`StatusBadge` requiere una descripción breve en español y la muestra con `Tooltip`. Para otras ayudas, importa `Tooltip` desde `@/components/ui/Tooltip` y pasa `label` (nombre accesible), `description` (explicación) y contenido visual sin interacción. El componente ya genera un botón. Colócalo junto a los enlaces y acciones, nunca dentro de ellos. La ayuda se muestra en la capa superior, se abre hacia arriba cuando falta espacio y se cierra al desplazar la vista.

- Mantén el cursor sobre la etiqueta durante 300 ms. Si lo retiras antes, la ayuda no aparece. Puedes mover el cursor al texto para leerlo.
- Enfoca la etiqueta con Tab o tócala para abrir la ayuda sin espera. Escape, la pérdida de foco o un segundo toque la cierran.
- Comprueba que la ayuda aparece desde la esquina superior derecha en 210 ms (`--ui-reveal`) y desaparece en 160 ms (`--ui-control`) sin desplazar el contenido. Con movimiento reducido, ambas transiciones son instantáneas.
- La superficie usa la curva continua `--curve-control`. El contenedor exterior proyecta la sombra para conservarla incluso cuando el navegador recorta la superficie con `clip-path`.

## Gráficas de gastos y compromisos

Abre [Gráficas](http://localhost:5173/sandbox/#graficas). Las tres vistas usan datos ficticios y comparten la selección y la tabla entre ambos temas. Enfoca la gráfica y recorre los puntos con las flechas. Prueba también «Ver importes» a 390 px de ancho. No se consulta Supabase.

| Vista | Pregunta y lectura | Ubicación web |
| --- | --- | --- |
| Ritmo | ¿Cuándo empezó a crecer la diferencia? Las líneas muestran el gasto acumulado durante los mismos días de cada mes. Una línea plana significa que ese día no se sumaron gastos. | Detalle de Cambio en gastos, al elegir Todos los gastos |
| Categorías | ¿Qué aumentos y reducciones explican el cambio neto? Las barras parten de cero. En el ejemplo, +$500 − $200 + $150 − $50 = +$400. | Desglose opcional del mismo detalle, con acceso posterior a los movimientos |
| Compromisos | ¿Cuándo termina una mensualidad? Las columnas suman MSI y recurrentes de cada mes. El ejemplo omite otras obligaciones e ingresos. | Compromisos → MSI y recurrentes |

El sandbox y la aplicación usan [FinancialChart](../src/components/charts/FinancialChart.tsx). El catálogo aporta ejemplos fijos y la web prepara las series con [chartSeries](../src/utils/chartSeries.ts). Consulta las [reglas de cálculo](../README.md#gráficas-en-la-web).

### Estilo de las gráficas

Usa la paleta del tema de cada vista previa. En Ritmo, la línea continua identifica el periodo actual y la discontinua el anterior. Las curvas monótonas pasan por los puntos diarios. En Categorías, conserva recta la base en cero y redondea el extremo libre con `radius.md`. La ayuda flotante usa la curva de control compacto y la sombra suave del sistema.

Compromisos conserva las columnas apiladas con MSI en violeta y recurrentes en azul. El fondo translúcido y los extremos redondos siguen el estilo de Balance. La ayuda de cada mes muestra el total y los dos importes. La tabla incluye los seis meses. En junio, sin MSI, la única barra conserva ambos extremos redondos.

### Elección técnica

[Recharts](https://github.com/recharts/recharts) ofrece componentes React y SVG. En esta prueba usa los tokens de cada tema, carga diferida, una tabla HTML alternativa y gráficos sin animaciones. [visx](https://github.com/airbnb/visx) ofrece piezas de menor nivel para controles más personalizados. [Chart.js](https://www.chartjs.org/docs/latest/general/accessibility.html) utiliza canvas y requiere implementar la alternativa accesible.

Recharts y react-is son dependencias de producción de la web. Al actualizar React, revisar que react-is coincida con su versión. El catálogo queda fuera del build de la aplicación y las gráficas se cargan bajo demanda.
