# Conciliar cortes desde el chat

La herramienta `propose_statement_review` necesita la misma clave con permiso de propuestas y el mismo inicio con `--proposals` que los borradores de gastos. No se envían archivos, números de tarjeta ni credenciales dentro del borrador.

1. Usa `get_card_period` para consultar cada corte confirmado, sus abonos y sus vencimientos. Para un gasto opcional consulta también `get_operation` y usa la versión vigente. No vuelvas a sumar el saldo anterior incluido en un corte posterior.
2. Envía una tarjeta y de uno a seis cortes con total y mínimo originales en centavos. Solo se agregan los abonos verificados que faltan. Los existentes se conservan salvo que se pidan retiros explícitos por identificador. Si un movimiento está en duda, mantenlo intacto e indica la diferencia frente a un saldo de referencia en la evidencia.
3. La app muestra el antes y el después. Las diferencias no generan movimientos. Los gastos simples del mismo ciclo son opcionales y empiezan sin marcar. Al corregir un importe cambia también su detalle y su único pago. Los ingresos, MSI y tickets divididos quedan fuera.
4. El autor puede descartar o aprobar desde la app con su contraseña en los 30 minutos siguientes. Se verifica la selección exacta, la versión de los gastos elegidos, el hogar y la vigencia. Un conflicto en cualquier corte revierte el lote. La conciliación no realiza pagos bancarios.
5. Consulta `get_proposal` para verificar el recibo, las correcciones opcionales seleccionadas y el impacto en gasto. Comprueba de nuevo los saldos por corte.

Para probar localmente ejecuta las migraciones, el guion transaccional de `supabase/tests/statement_review.sql`, las pruebas del MCP y el recorrido de Chrome de escritorio y PWA con sesión simulada.
