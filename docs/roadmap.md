# Roadmap de Control de Gastos

La v2.2 explica qué cambió en el gasto del hogar con los movimientos que ya registramos. La PWA y el MCP local utilizan las mismas reglas de cálculo.

## Principios de producto

Ayudamos al hogar a organizarse, detectar patrones y ahorrar. Antes de añadir un campo o una pantalla, explica qué decisión facilita o qué trabajo evita.

- **Capturar lo mínimo indispensable.** Aprovecha primero los datos existentes. El uso diario debe funcionar aunque falten detalles.
- **Calcular automáticamente lo que se pueda.** Distingue las estimaciones de los datos confirmados y permite corregirlas sin repetir la captura.
- **Mostrar información que ayude a decidir.** Explica qué cambió, cuánto representa y qué movimientos lo sustentan. Omite conclusiones si falta evidencia.
- **Dejar el detalle como opción.** Mantén el flujo frecuente corto. Ofrece el desglose a quien lo necesite y evita exigir conciliaciones o cálculos bancarios.

## Orden de entrega propuesto

| Versión | Pregunta que queremos responder | Primera entrega |
| --- | --- | --- |
| 2.1.1 | ¿Cuánto arrastro de la tarjeta? | Saldo financiado incluido una vez en el próximo corte |
| **2.2** | **¿En qué gastamos más y por qué?** | Explicar la variación del gasto desde Resumen |
| 2.3 | ¿Dónde podríamos ahorrar? | Compras frecuentes, suscripciones y compromisos que terminan |
| 2.4 | ¿Qué queda comprometido hasta mi próximo ingreso? | Calendario y proyección sencilla |
| 2.5 | ¿Cuánto tengo disponible? | Cuentas y saldos opcionales |
| 2.6 | ¿Cómo sostengo mi meta con menos trabajo? | Presupuestos reutilizables, ahorro y automatización |
| 3.0 | ¿Puedo preguntar por mis gastos en lenguaje natural? | Consultas verificables sobre el historial |

El orden cambia respecto a la propuesta original. Adelantamos el análisis y posponemos las cuentas hasta que hagan falta para responder preguntas sobre liquidez. Validaremos cada entrega antes de ampliar el alcance.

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

## v2.1.1 — Pagos parciales

Implementado localmente. Después del vencimiento, si los abonos cubren el mínimo registrado, el saldo restante entra una sola vez en la estimación siguiente. Resumen indica cuánto incluye. Al confirmar el corte, prevalece el total del banco. El detalle anterior queda en el historial. [Funcionamiento y límites](../README.md#registro-de-abonos).

## v2.2 — Explicar los cambios del gasto

**Primera entrega implementada localmente en web y móvil.** [Cómo se elige el cambio destacado](../README.md#cambio-en-gastos).

- [x] Usar el periodo activo de Resumen y excluir fechas futuras. Comparar el mes en curso hasta el mismo día disponible del anterior.
- [x] Destacar la categoría o comercio con la mayor variación en pesos en la dirección del cambio neto. Mostrar número de compras y promedio por comercio cuando corresponde.
- [x] Abrir los movimientos de ambos periodos desde el detalle. Conservar en la web la opción de ver todos los gastos.
- [x] Probar meses de distinta duración, rangos, pagos divididos, MSI y ausencia de historial. Omitir explicaciones con cargas incompletas.

- [x] Web. Comparar el ritmo de gasto y los cambios por categoría en el detalle. Mostrar los seis meses de MSI y recurrentes en Compromisos. [Guía de gráficas](../README.md#gráficas-en-la-web).

Ejemplo ficticio del 1 al 15 de diciembre frente al 1 al 15 de noviembre

> Gastaste $850 más. Restaurantes explica $600 del aumento. Hiciste 8 compras frente a 5, con el mismo promedio de $200.

Validar con el uso diario si el cambio destacado ayuda a entender el gasto antes de incorporar más indicadores.

## v2.3 — Oportunidades de ahorro

- [ ] Agrupar compras frecuentes y mostrar su costo acumulado. No asumir que son prescindibles.
- [ ] Mostrar el costo anual estimado de recurrentes activos y avisar si cambia su importe.
- [ ] Indicar qué mensualidades MSI terminan pronto y cuánto dejarán de comprometer al mes.
- [ ] Permitir simular una compra menos al mes con el promedio observado, sin modificar el historial.

## v2.4 — Compromisos y proyecciones

- [ ] Sumar tarjetas, MSI y recurrentes hasta una fecha elegida, descontando abonos y evitando contar dos veces los cargos de tarjeta.
- [ ] Permitir guardar el siguiente ingreso de forma opcional. Mostrar compromisos aunque falten ingresos o saldos. Calcular disponible solo con un saldo de partida conocido.

## v2.5 — Cuentas opcionales

- [ ] Empezar con saldo inicial y fecha de referencia. Mantener el registro de gastos independiente de la configuración de cuentas.
- [ ] Añadir transferencias y origen de abonos sin duplicar gastos. Evaluar crédito disponible y patrimonio cuando los saldos sean confiables.

## v2.6 — Presupuestos, metas y menos captura

- [ ] Reutilizar presupuestos, anticipar desviaciones y ofrecer metas con aportación mensual.
- [ ] Priorizar las tareas manuales más frecuentes para mejorar sugerencias de captura e importación con revisión de duplicados.

## v3.0 — Asistente financiero con IA

[Plan del MCP personal y transición al servicio remoto](mcp-personal.md)

**Objetivo.** Consultar el historial y simular escenarios en lenguaje natural.

- [x] MCP personal. Consultar contexto, movimientos y comparativas por periodo desde un cliente de escritorio.
- [x] Entrega MCP 2.1. Consultar presupuestos, detalle de tickets, recurrentes y MSI activos en modo lectura.
- [x] Entrega MCP 2.2. Consultar cortes y próximos pagos para preparar la conciliación de estados de cuenta.
- [x] MCP 3. Primer contraste asistido de dos estados de cuenta con los movimientos del ciclo, sin modificar registros.
- [x] MCP 4.1. Ensayar propuestas de descripción, revisión parcial, rechazo y caducidad en un simulador independiente. Mantener bloqueados los importes.
- [x] MCP 4.2. Simular correcciones de gastos, abonos y posibles reembolsos sin capturar campos adicionales en la PWA. Mostrar la diferencia tanto con la hipótesis como sin ella.
- [ ] MCP 4.3. Evaluar la autorización independiente antes de considerar escrituras reales. Mantener el desglose bancario opcional.
- [ ] Responder preguntas sobre saldos futuros y precios comparables por supermercado.
- [ ] Simular cambios de hábitos y compras a MSI con el motor financiero.
- [ ] Mostrar periodos, supuestos y movimientos que respaldan cada resultado.
- [ ] Limitar el acceso a la información necesaria según los permisos del hogar.

El motor calcula los importes. La IA interpreta preguntas y explica resultados.

## Trabajo transversal

- **Prioridad crítica.** Consistencia de datos, paginación y pruebas de integración y RLS.
- **Prioridad alta.** Separar responsabilidades de `useData.tsx`, verificar paridad web/móvil, monitorear errores, invalidar caché selectivamente y sincronizar el hogar en tiempo real.
- **Prioridad media.** Dividir el bundle por rutas, admitir captura sin conexión con sincronización posterior, auditar cambios por integrante y probar regresiones visuales.

## Ideas para evaluar después

Comparación de precios por producto, importación bancaria avanzada, inversiones, múltiples monedas y rediseño de navegación. Retomar solo si resuelven una necesidad observada sin complicar el registro habitual.
