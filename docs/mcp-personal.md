# MCP personal de Control de Gastos

[Guía de instalación y uso del MCP local](../mcp/README.md)

Plan de trabajo para la web/PWA. Sustituye la propuesta de chat integrado. El usuario sigue registrando sus gastos durante el mes. El asistente externo ayuda a entender cambios de consumo y, al cierre, contrasta lo registrado con el estado de cuenta. La web sigue funcionando sin IA.

## Primera entrega y criterio de éxito

> ¿Por qué gastamos más en supermercado en noviembre que en octubre? ¿Qué cambio concreto podríamos probar?

Con un cliente de escritorio y dos meses de datos de prueba, obtener ambos importes, diferencia, número de compras distintas y desglose por operación. El modelo puede distinguir frecuencia de importe medio y estimar el efecto de volver a la frecuencia anterior si hay evidencia suficiente. Debe mostrar los supuestos, señalar periodos parciales y abstenerse de atribuir causas personales. Dos meses permiten comparar, pero no establecer una tendencia sostenida.

Prueba de referencia con datos ficticios en MXN. Octubre tiene cuatro compras de $500. Noviembre tiene cinco de $500, una de ellas dentro de un ticket de $800 con $300 de otra categoría. Esperamos $2,000 frente a $2,500, un aumento de $500 (25 %) y una compra adicional. Dividir el pago del ticket entre dos tarjetas no altera el resultado. Los importes deben coincidir al centavo con la web.

## Diseño mínimo

- Crear `mcp/` en este repositorio con compilación TypeScript independiente de Vite. Separar `local/` (proceso Node, sesión y transporte), `tools/` (contratos y ejecución) y `prompts/` (guías en español). Evitar reorganizar toda la PWA. Consultar los [transportes de MCP](https://modelcontextprotocol.io/specification/latest/basic/transports) y fijar versiones compatibles con el primer cliente.
- Pasar a cada herramienta un contexto creado por el servidor con usuario, hogar verificado, permisos, fecha local y acceso limitado a datos. El modelo solo elige filtros. La configuración de pantalla de la PWA no viaja al escritorio.
- [useData](../src/hooks/useData.tsx) combina consultas, reconstrucción de operaciones, estado React y efectos como la creación de métodos predeterminados. No ejecutar el proveedor en Node. Mantener el CRUD web en el hook y extraer primero las transformaciones puras. Antes de mover consultas a un lector común, actualizar la convención de AGENTS.md en el mismo cambio. Mantener `useData()` como entrada de los componentes.
- El [cliente web](../src/utils/supabase.ts) depende de Vite y del navegador. Crear un cliente Supabase independiente para Node con clave pública y sesión del usuario. Sin clave administrativa, SQL libre, endpoint público ni proveedor de IA contratado por el proyecto.

## Secuencia de implementación

### 1. Conexión personal de solo lectura

- [x] Probar el arranque por stdio con un cliente de escritorio. Reservar stdout para MCP. Excluir credenciales, documentos y movimientos de los registros.
- [x] Crear comandos locales de inicio y cierre de sesión fuera del chat. Usar el acceso por correo y contraseña existente con entrada oculta y guardar la sesión en el llavero del sistema. El acceso requiere un llavero disponible. Nunca incluir secretos en la configuración del asistente.
- [x] Implementar `get_context` con fecha, categorías y métodos de pago identificables por alias y últimos cuatro dígitos cuando existan. Resolver pertenencia desde `household_members`, respetar RLS y descartar resultados si cambia el hogar. Excluir perfiles, códigos de invitación y ubicaciones.
- [ ] Verificar con dos hogares de prueba, sesión caducada y cambio de hogar. El servidor solo expone lecturas. La sesión normal de Supabase puede tener permisos más amplios, por lo que debe permanecer fuera del alcance del modelo.

### 2. Análisis con evidencia

- [x] Implementar `get_summary` para rangos explícitos y comparación, y `list_movements` con filtros, paginación estable y referencias a operación y pago. Devolver importes en centavos, moneda, fechas, cobertura y contribución al total. Limitar filas por respuesta y permitir seguir el desglose.
- [x] Reutilizar [carga paginada](../src/utils/loadHistory.ts), [libro mensual](../src/utils/movementLedger.ts), [distribución por categoría](../src/utils/operationAmounts.ts) y diferencias entre totales en centavos. Conservar las compras previas con mensualidades vigentes. No sumar la compra informativa a sus cuotas. Si faltan páginas o relaciones, devolver cobertura incompleta sin total definitivo.
- [ ] Entregar una guía de análisis que pida evidencia por movimiento, considere muestras pequeñas y separe observaciones de escenarios. Mantener descripciones autosuficientes en cada herramienta para clientes sin soporte de prompts.
- [ ] Validar el ejemplo inicial, meses sin actividad, base cero, periodo parcial, papelera, compras mixtas y MSI. No interpretar balance mensual como efectivo disponible.

### 2.1. Análisis financiero avanzado · implementado en el servidor local 0.2.1

- [x] `get_budgets` compara límites y consumo por categoría en un mes natural. Conserva los gastos sin presupuesto y separa un saldo agotado de un exceso.
- [x] `get_operation` consulta una operación seleccionada desde `list_movements`. Devuelve partidas, cantidades, precios, importe sin detallar y pagos divididos. Las descripciones solo se leen al pedir el ticket.
- [x] `get_recurring_charges` distingue cargos variables, promedios mensuales y próximas fechas proyectadas. Permite incluir plantillas pausadas.
- [x] `get_installments` ordena los MSI activos por último vencimiento pendiente. Usa el calendario bancario, los cortes confirmados y sus abonos.
- [x] Verificar con datos ficticios el contrato de siete consultas de lectura, los pagos divididos, los abonos parciales y la liquidación anticipada.
- [ ] Tras reconectar Codex Desktop, contrastar una categoría, un ticket, una recurrencia y un MSI con las pantallas del mismo hogar. Probar RLS entre hogares en Supabase local antes de distribuir.

### 2.2. Tarjetas y preparación de la conciliación · implementado en el servidor local 0.2.2

- [x] Incorporar `get_upcoming_payments` con [próximos pagos](../src/utils/upcomingCardPayments.ts), fechas de corte, vencimientos, mínimos, abonos y saldos pendientes. Separar cifras estimadas y confirmadas. Evitar sumar otra vez las cuotas incluidas en el estado de cuenta.
- [x] Añadir `get_card_period` con [periodos de tarjeta](../src/utils/paymentPeriods.ts), pagos aplicados y movimientos cercanos al límite identificados por separado. Comparar solo la parte pagada con esa tarjeta. Usar la cuota de MSI del ciclo y distinguir abonos, devoluciones y cargos.
- [x] Verificar con datos ficticios los resultados con cortes consecutivos, día fijo, días hábiles CNBV y pagos parciales.

- [ ] Contrastar un corte y sus abonos con la PWA del mismo hogar tras reconectar Codex Desktop.

### 3. Conciliación asistida sin escrituras · primer caso revisado

- [ ] Usar primero un PDF ficticio legible por el cliente. El modelo interpreta el documento y propone correspondencias. El MCP no necesita recibir el archivo ni incorporar lectores por banco. Si el cliente procesa adjuntos en la nube, el documento puede salir del equipo. Para uso privado elegir procesamiento local o compartir datos previamente anonimizados.
- [ ] El LLM aporta página o fila, fecha, concepto, importe, referencia interna y motivo de cada coincidencia dudosa. Clasifica faltantes, registros sin correspondencia y diferencias. Nunca deducir que un registro sobra solo porque no aparece en el PDF.
- [ ] Validar con código únicamente referencias, reutilización de filas, sumas por tipo y diferencias contra totales comparables. Si faltan páginas, hay dudas de lectura o no hay totales de control, indicar revisión parcial. Una suma coincidente por sí sola no demuestra cobertura.
- [ ] Probar dos compras del mismo importe, cargo desplazado al siguiente corte, pago dividido, mensualidad, devolución, PDF incompleto e instrucciones maliciosas dentro del texto. El documento se trata como datos. Ninguna conciliación de esta fase modifica registros.

### 4.1. Simulación local · implementada

- [x] Aislar el ensayo del MCP de la cuenta. El [simulador](../mcp/README.md#simulación-local-de-correcciones) usa una copia resumida de cortes y una base SQLite local. El servidor habitual mantiene sus nueve consultas.
- [x] Permitir propuestas solo para descripciones de ajustes que coinciden con el IVA. Comparar importes históricos por separado. No proponer cambios de importe, fecha, categoría, abono, saldo o reembolso.
- [x] Validar selección, revisión y caducidad. Ensayar el efecto en la copia dentro de una única transacción. Conservar el historial de propuestas locales, incluidas las rechazadas.
- [ ] Contrastar el importe y fecha de consulta de la app bancaria con el corte correspondiente, la etiqueta exacta y los pagos posteriores. Si faltan datos, conservar la discrepancia abierta.

### 4.2. Correcciones y abonos en la copia local · implementada

- [x] Simular las diferencias de importe en compras y la sustitución de un ajuste por IVA. El cálculo del saldo parte del PDF, que ya incorpora ese IVA.
- [x] Aplicar una sola vez el abono posterior al corte en la proyección. Separar su efecto del cambio de gasto y conservar intactos los importes guardados.
- [x] Contrastar las dos cifras de la captura bancaria con y sin un posible reembolso. La coincidencia aritmética deja el reembolso sin verificar.
- [x] Conservar el flujo diario de la PWA. El desglose se calcula únicamente al consultar el simulador. No se piden tres saldos al hogar.
- [ ] Verificar con evidencia bancaria la fecha y aplicación efectiva del reembolso antes de proponer una corrección real.

### 4.3. Correcciones reales con autorización independiente · sin habilitar

La revisión desde la terminal solo sirve para ensayos. Antes de habilitar escrituras reales se requiere una autorización que el asistente no pueda otorgar por sí mismo. Las simulaciones no se pueden promover a cambios reales.

- [ ] Exponer solo `propose_changes`. Generar una propuesta temporal con usuario, hogar, caducidad, identificadores estables, versión original, antes/después e impacto. Empezar por altas simples y correcciones individuales. Dejar MSI, pagos divididos complejos y eliminaciones para revisión manual en la PWA.
- [ ] Revisar y seleccionar filas desde un comando local independiente del asistente. La confirmación debe vincularse al contenido exacto. Si el cliente tiene acceso al shell, exigir presencia del usuario mediante el sistema operativo o confirmar en la PWA antes de habilitar escrituras. Un argumento como `approved=true` no acredita consentimiento.
- [ ] Revalidar permisos y versiones al aplicar. [add_movements](../supabase/migrations/20261222120000_add_movements.sql) admite altas simples en lote. Para ediciones usar `save_operation` con versión esperada y conservar detalles y pagos. Reutilizar [alertas de duplicados](../src/utils/duplicateDetection.ts). Separar resultados de altas y ediciones, sin prometer atomicidad conjunta.
- [ ] Releer y mostrar qué se aplicó. Probar selección parcial, rechazo, caducidad, reintento con los mismos UUID, cambio desde la web y fallo parcial. Reprocesar un PDF debe volver a consultar lo existente antes de sugerir altas.

### 5. Transición a servicio remoto

Conservar las herramientas, esquemas, guías, cálculos y pruebas. Mantener disponible el proceso local. Agregar un adaptador HTTP compatible con los clientes elegidos y verificar la [especificación de autorización MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization) vigente antes de desplegar.

| Decisión local | Trabajo para publicación |
| --- | --- |
| Sesión en el equipo | OAuth por conexión, validación del destinatario del token, permisos y revocación. Resolver el acceso delegado a Supabase sin reenviar tokens ajenos ni eludir RLS |
| Contexto por llamada | Aislar solicitudes concurrentes y probar que dos hogares nunca compartan caché ni respuestas |
| Propuesta temporal | Persistir propuestas con caducidad y auditoría mínima. Aprobar desde la PWA autenticada y proteger contra reejecución |
| Uso personal | Medir consultas, transferencia y ejecución. Aplicar límites por usuario y globales, con suspensión del MCP antes de afectar a la PWA |

Publicar primero solo lectura. Evaluar alojamiento y cuotas con mediciones reales. Si no se puede garantizar el límite de gasto cero, mantener la distribución local. No hace falta elegir proveedor ni crear infraestructura remota para la primera entrega.

## Verificación de cada entrega

Ejecutar Vitest y las verificaciones del repositorio (typecheck, build, dev y smoke). Añadir pruebas del protocolo por stdio y de integración contra Supabase local con datos sintéticos. El smoke usa sesión simulada y no valida RLS. Evaluar por separado las respuestas del modelo con los mismos casos de referencia. No versionar estados de cuenta reales.
