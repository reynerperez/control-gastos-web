# Catálogo de desarrollo

Con Vite activo, abre [el sandbox](http://localhost:5173/sandbox/).
Esta entrada HTML vive fuera de la aplicación. El build habitual de Vite solo incluye la entrada principal.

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
