# Roadmap de Control de Gastos

Propuesta del 21 de diciembre de 2026 · Base v2.0.0 · Horizonte aproximado de seis meses

El objetivo es que cada hogar pueda responder en menos de diez segundos cuánto tiene, cuánto debe, cuánto tiene comprometido y cuánto puede gastar hoy. La web lidera las entregas y comparte con la app móvil los cálculos y las reglas de datos.

Ya contamos con movimientos desglosados, pagos divididos, escaneo y dictado, tarjetas con cortes y abonos, MSI, recurrentes, calendario, presupuestos por categoría, espacios compartidos y avisos web. El siguiente paso es conectar estos datos con el dinero disponible.

| Versión | Entrega | Prioridad | Estimación |
| --- | --- | --- | --- |
| 2.1 | Estabilidad y confianza en los datos | Crítica | 1–2 semanas |
| 2.2 | Cuentas y saldos reales | Alta | 3–4 semanas |
| 2.3 | Flujo de efectivo y proyecciones | Alta | 3 semanas |
| 2.4 | Reportes y análisis financiero | Alta | 2–3 semanas |
| 2.5 | Presupuestos y ahorro | Alta | 3 semanas |
| 2.6 | Automatización y conciliación | Media | 3–4 semanas |
| 3.0 | Asistente financiero con IA | Media | 4–5 semanas |

Los plazos dependen de la dedicación disponible. En los primeros tres meses priorizamos integridad del historial, cuentas y transferencias, ingresos recurrentes, disponibilidad proyectada y comparativas mensuales.

## v2.1 — Estabilidad y confianza en los datos

**Implementada en los repositorios locales.** Se puede consultar el historial de varios años y detectar cargas incompletas antes de confiar en los totales. La publicación requiere aplicar la migración de papelera y actualizar Web Push según el [README](../README.md#papelera-de-movimientos).

- [x] Paginar el historial de movimientos en web y móvil. Probar más de 1,000 filas, límites menores, pagos divididos entre páginas y fallos intermedios.
- [x] Mostrar errores de carga del historial y permitir reintentar sin publicar historiales parciales.
- [x] Exportar movimientos filtrados a CSV y Excel en la web, con desgloses, MSI y pagos divididos.
- [x] Duplicados, fase 1. Detectar coincidencias durante el alta, explicar los motivos y solicitar confirmación desde 90 puntos.
- [x] Duplicados, fase 2. Revisar y comparar posibles duplicados del historial desde Movimientos.
- [x] Duplicados, fase 3. Recordar coincidencias descartadas y permitir eliminar duplicados con recuperación desde la papelera.
- [x] Recuperar movimientos eliminados desde una papelera.
- [x] Probar con [Supabase local](../supabase/tests/history.sql) la lectura, escritura, paginación y separación de hogares mediante RLS.
- [x] Automatizar pruebas web y de base de datos en [GitHub Actions](../.github/workflows/verify.yml).
- [x] Comparar el motor, pruebas y archivos comunes con `node scripts/check-shared.mjs`.
- [x] Revisar [componentes visuales y selector de periodo](../README.md#revisión-de-componentes-compartidos-de-la-v21) entre plataformas.
- [x] Alinear la documentación de fechas de pago con la migración que reincorporó el día fijo.

## v2.2 — Cuentas y saldos reales

**Objetivo.** Consultar cuánto dinero tiene el hogar, dónde se encuentra y cuánto debe.

- [ ] Registrar cuentas individuales y compartidas con saldo inicial y fecha de referencia.
- [ ] Actualizar saldos con movimientos, transferencias, retiros de efectivo y ajustes conciliados.
- [ ] Asociar cada abono de tarjeta con su cuenta de origen.
- [ ] Mostrar límite y crédito disponible por tarjeta.
- [ ] Calcular patrimonio neto del hogar a partir de saldos, ahorro, inversiones y deudas.

Una transferencia entre cuentas propias conserva el patrimonio. Pagar una tarjeta reduce la deuda y el saldo de origen sin duplicar el gasto de la compra.

## v2.3 — Flujo de efectivo y proyecciones

**Objetivo.** Conocer el impacto de una compra antes de realizarla.

- [ ] Configurar ingresos recurrentes, incluida la nómina quincenal.
- [ ] Proyectar el saldo a 7, 15, 30 y 90 días en una gráfica.
- [ ] Mostrar el disponible hasta el siguiente ingreso y el importe diario sugerido tras compromisos y reservas.
- [ ] Distinguir importes estimados de confirmados y alertar sobre faltantes.
- [ ] Simular compras al contado y a MSI con tarjeta recomendada, primer pago e impacto mensual.

Ejemplo ilustrativo para el resumen del hogar. Con $18,500 disponibles, $8,200 de tarjetas, $1,450 de servicios y $3,000 reservados, quedan $5,850 para nueve días, equivalentes a $650 diarios. Cada compromiso debe descontarse una sola vez.

## v2.4 — Reportes y análisis financiero

**Objetivo.** Entender cómo evolucionan los gastos y qué explica los cambios.

- [ ] Comparar ingresos y gastos de los últimos 12 meses, el mes anterior y el mismo mes del año pasado.
- [ ] Mostrar evolución del patrimonio, deuda y tasa de ahorro mensual.
- [ ] Analizar categorías, comercios, gastos pequeños, gastos fijos y variables y aportaciones por integrante.
- [ ] Generar avisos mediante cálculos verificables sobre cambios de consumo, costo anual de suscripciones y próximos planes MSI por terminar.
- [ ] Normalizar nombres, presentaciones y unidades de productos de tickets para comparar precios por comercio y medir la evolución de la canasta del hogar.

## v2.5 — Presupuestos y metas de ahorro

**Objetivo.** Detectar desviaciones a tiempo y reservar dinero para objetivos del hogar.

- [ ] Copiar presupuestos del mes anterior, repetirlos y asignarlos por grupo.
- [ ] Sugerir montos según el historial y permitir acumular sobrantes.
- [ ] Avisar al alcanzar 80 % y 100 % y estimar el gasto al cierre del mes.
- [ ] Configurar reglas como 50/30/20 mediante las clasificaciones existentes.
- [ ] Crear metas individuales y compartidas con monto, fecha, avance y aportación mensual necesaria. Incluir fondo de emergencia, vacaciones, vivienda, automóvil y liquidación de deuda.

## v2.6 — Automatización y conciliación bancaria

**Objetivo.** Reducir el trabajo manual sin perder control sobre lo que se guarda.

- [ ] Importar CSV y Excel y ofrecer lectura asistida de estados de cuenta PDF.
- [ ] Comparar con movimientos existentes, señalar duplicados, diferencias y cargos desconocidos y conciliar saldos.
- [ ] Revisar y confirmar antes de importar.
- [ ] Configurar reglas por descripción para categorizar, solicitar desglose o vincular un recurrente.
- [ ] Aprovechar correcciones previas para mejorar sugerencias de escaneo y dictado.

## v3.0 — Asistente financiero con IA

[Plan de integración y criterios de lanzamiento de la beta web](asistente-ia.md)

**Objetivo.** Consultar el historial y simular escenarios en lenguaje natural.

- [ ] Responder preguntas sobre consumo, compromisos, saldos futuros y precios por supermercado.
- [ ] Simular cambios de hábitos y compras a MSI con el motor financiero.
- [ ] Mostrar periodos, supuestos y movimientos que respaldan cada resultado.
- [ ] Limitar el acceso a la información necesaria según los permisos del hogar.

El motor calcula los importes. La IA interpreta preguntas y explica resultados.

## Trabajo transversal

- **Prioridad crítica.** Consistencia de datos, paginación y pruebas de integración y RLS.
- **Prioridad alta.** Separar responsabilidades de `useData.tsx`, verificar paridad web/móvil, monitorear errores, invalidar caché selectivamente y sincronizar el hogar en tiempo real.
- **Prioridad media.** Dividir el bundle por rutas, admitir captura sin conexión con sincronización posterior, auditar cambios por integrante y probar regresiones visuales.

## Navegación propuesta

- **Resumen** con disponibilidad y próximos pagos.
- **Actividad** con Movimientos, Calendario y Cuentas.
- **Planificación** con Compromisos, Presupuestos, Metas y Proyección.
- **Análisis** con Reportes y Asistente IA.
- **Ajustes** para configurar el espacio y las preferencias.

Se conserva el sistema de diseño actual. Quedan para una evaluación posterior la conexión directa con bancos, la gestión avanzada de inversiones y criptomonedas, las múltiples monedas, la gamificación, un rediseño general y una migración completa de arquitectura.
