# Catálogo de desarrollo

Con Vite activo, abre [el sandbox](http://localhost:5173/sandbox/).
Esta entrada HTML vive fuera de la aplicación. El build habitual de Vite solo incluye la entrada principal.

- En [Interacciones](http://localhost:5173/sandbox/#interacciones), prueba un abono, la liquidación y el detalle desplegable con teclado y puntero. Repite con movimiento reducido. La [guía de componentes](../README.md#interacciones-y-confirmaciones) explica cómo reutilizar cada patrón.
- Usa el enlace de cada sección para compartir un ejemplo, como [Botones](http://localhost:5173/sandbox/#botones).
- En **Comparar**, los controles de ambos temas comparten el estado del ejemplo. Restablecer vuelve a los datos iniciales.
- El estado de revisión de cada sección se almacena únicamente en el navegador. Cambiarlo no modifica tokens, componentes ni datos de la aplicación.
- Registra nuevas secciones en `src/sandbox/catalog.ts` y monta sus ejemplos en `Gallery.tsx` o `Foundations.tsx`. Usa componentes reales, sin sesión ni proveedores de datos.
- Anota diferencias detectadas en `Review.tsx`. Los ajustes visuales experimentales se mantienen en el sandbox hasta su aprobación.
