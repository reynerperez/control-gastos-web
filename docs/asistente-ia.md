# Plan de integración del asistente financiero

> Propuesta histórica sustituida por el [plan del MCP personal](mcp-personal.md). El chat integrado y la extensión a Expo quedan fuera del alcance vigente.

Propuesta para la [v3.0](roadmap.md#v30--asistente-financiero-con-ia) · Web primero · 4–5 semanas estimadas para una beta de solo lectura

## Primera entrega

Desde Resumen, una persona abre «Preguntar al asistente», ve el hogar y el periodo activos y escribe «¿Cuánto gastamos en comida el mes pasado?». La aplicación interpreta el periodo, identifica la categoría y presenta el importe con un enlace al desglose. Si existen «Supermercado» y «Restaurantes» y no hay una coincidencia clara, ofrece elegir una o ambas antes de calcular.

Ejemplo con datos ficticios para una consulta hecha en diciembre de 2026, tras elegir Supermercado.

> **Supermercado · 1–30 de noviembre de 2026**
>
> Gastaron **$2,450 MXN** en Supermercado. El total incluye $300 de una parcialidad a MSI que venció en noviembre.
>
> **Ver desglose** · **Comparar con octubre**

El desglose debe mostrar la contribución de cada movimiento al total. Si un ticket de $800 incluye $500 de Supermercado, se muestran esos $500 y un enlace al ticket completo. Abrir Movimientos con un filtro de categoría puede incluir el ticket entero y mostrar una cifra distinta.

| Pregunta admitida | Fuente de cálculo en la web | Evidencia visible |
| --- | --- | --- |
| ¿Cuánto gastamos este mes? ¿Y en transporte? | [Libro de movimientos](../src/utils/movementLedger.ts) y [resumen](../src/utils/dashboardInsights.ts) | Rango, categorías y aportación por movimiento |
| ¿Gastamos más que el mes pasado? | Misma comparación que Resumen, mediante `compareExpenses` | Ambos rangos, importes y diferencia. Explicitar si el mes es parcial |
| ¿Cuánto queda para restaurantes en mayo? | Regla mensual de [Presupuestos](../src/screens/BudgetsScreen.tsx) | Límite, gasto y saldo o exceso. Distinguir presupuesto ausente de agotado |
| ¿Qué tarjetas vencen próximamente? | [Próximos pagos](../src/utils/upcomingCardPayments.ts) y calendario del hogar | Tarjeta, corte, vencimiento, importe pendiente y estado estimado o confirmado |

## Flujo técnico

1. **Interfaz.** Abrir el asistente con `useModals()` desde Resumen y reutilizar Modal, Button, Field y AppIcon. Mostrar preguntas sugeridas, carga, cancelación, aclaraciones y reintento. Mantener la conversación en memoria. Al cambiar de hogar o cerrar sesión, borrar el contexto y descartar respuestas en curso.
2. **Interpretación.** Añadir una llamada en [useData](../src/hooks/useData.tsx) a una nueva Edge Function `financial-assistant`. Siguiendo el patrón de [scan-receipt](../supabase/functions/scan-receipt/index.ts), validar sesión, tamaño y cuota antes de llamar al proveedor. Evaluar primero el proveedor configurado para dictado con ejemplos sintéticos en español de México. Usar secreto y cuota independientes.
3. **Contrato.** El modelo recibe la pregunta y devuelve una intención de una lista cerrada con parámetros. Por ejemplo, `{"intent":"gasto_categoria","periodo":"mes_anterior","categoria":"comida"}`. Validar el esquema en función y cliente. Rechazar campos inesperados, rangos inválidos, instrucciones de escritura y consultas fuera de alcance. El modelo no genera SQL, enlaces ni cifras de respuesta.
4. **Resolución local.** Un módulo puro de TypeScript resuelve fechas relativas con la fecha local y nombres con los catálogos del hogar. Si se omite el periodo, usar el seleccionado y mostrarlo. Resolver «¿y en octubre?» conservando solo los filtros confirmados de la consulta anterior dentro de la sesión. Pedir aclaración si falta el año y hay varias interpretaciones razonables.
5. **Cálculo y presentación.** Usar `useMovementLedger` y los selectores existentes con datos autorizados de `useData()`. Si faltan datos necesarios, ofrecer reintentar. Generar la explicación con plantillas en español y construir enlaces locales desde registros válidos. Las preguntas sugeridas pueden ejecutar directamente una intención sin consumir IA.
6. **Móvil.** Una vez estable el contrato, copiar tipos, validadores y funciones puras a Expo, verificar paridad con los mismos casos y añadir una pantalla nativa. La estimación inicial cubre la beta web. Las migraciones se mantienen en este repositorio.

## Privacidad, coste y disponibilidad

- Antes del primer envío, explicar que el proveedor recibe el texto escrito, que puede contener datos personales. No adjuntar historial, tickets, nombres de integrantes, ubicaciones, catálogos ni resultados. Revisar la retención del proveedor antes de activar la beta.
- Mantener las lecturas financieras bajo las políticas RLS existentes. La función de interpretación no necesita consultar movimientos ni usar una clave de servicio. Añadir una migración en `supabase/migrations/` para una cuota atómica por usuario autenticado, separada del escaneo.
- Registrar solo intención, latencia, consumo y código de resultado. Fijar límite de gasto y tiempo de espera antes del piloto. Si falla el proveedor o se agota la cuota, mantener las preguntas predefinidas y el acceso a las pantallas originales.
- Activar por etapas con un interruptor en servidor. Para retirar la beta, deshabilitar la función y ocultar el acceso sin modificar datos financieros.

## Orden de implementación

| Semana | Trabajo | Criterio de salida |
| --- | --- | --- |
| 1 | Preparar consultas sintéticas, contrato, selectores y un prototipo de gasto por categoría con botones | El desglose suma exactamente lo que muestra Resumen, incluso con pagos divididos y MSI |
| 2 | Integrar la función, el proveedor, validación, cuota y manejo de errores | La pregunta libre reproduce el prototipo. Una sesión inválida no consume llamadas al proveedor |
| 3 | Completar comparativas, presupuestos, vencimientos, aclaraciones y enlaces | Cada respuesta se verifica en su pantalla de origen y distingue estimaciones |
| 4 | Probar con dos hogares, revisar privacidad, accesibilidad y costes, activar piloto limitado | Se cumplen los criterios de lanzamiento y se ha probado la desactivación |
| 5, si hace falta | Corregir errores del piloto y repetir evaluaciones | Decidir si ampliar la beta según precisión, latencia y coste por consulta resuelta |

## Pruebas de lanzamiento propuestas

- **Interpretación.** Preparar al menos 60 preguntas etiquetadas con variaciones regionales, fechas relativas, ambigüedades y solicitudes fuera de alcance. Exigir al menos 95 % de aciertos en intención y parámetros para preguntas inequívocas. Revisar por separado las aclaraciones y rechazos.
- **Importes.** Exigir coincidencia al centavo con las pantallas en todos los casos de referencia. Cubrir tickets mixtos, MSI, pagos divididos, abonos, papelera, meses sin actividad, cambios de año, día fijo y días hábiles CNBV. Un historial incompleto nunca produce un total.
- **Aislamiento.** Probar en Supabase local con dos hogares y cambios de sesión durante una solicitud. Verificar que no se mezclen datos, que ninguna petición modifique movimientos y que el proveedor reciba únicamente el texto previsto además de las instrucciones fijas.
- **Regresión.** Ejecutar `npm test`, `npm run typecheck`, `npm run build` y `npm run smoke` con Vite activo. Usar respuestas simuladas para navegador y una prueba independiente de la función con proveedor controlado. El smoke actual solo comprueba la interfaz con sesión simulada.

## Ampliaciones y dependencias

| Capacidad | Condición para habilitarla |
| --- | --- |
| ¿Cuánto puedo gastar hasta la quincena? | Cuentas conciliadas de v2.2 y flujo de efectivo de v2.3. El balance del periodo no representa efectivo disponible |
| ¿Qué cambia si compro a seis MSI o reduzco mis gastos? | Simulador de v2.3 con escenario base, supuestos y diferencias por mes, sin guardar movimientos |
| ¿Dónde me conviene comprar este producto? | Normalización de productos, presentaciones y unidades de v2.4, con fecha y precio por unidad |
| Crear un movimiento desde el chat | Etapa opcional. Abrir un borrador en el formulario actual, conservar detección de duplicados y exigir guardado explícito |
