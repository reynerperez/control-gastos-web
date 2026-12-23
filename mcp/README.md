# Control de Gastos en Codex

Servidor local de lectura para Node 22.21 o posterior. Se inicia desde la terminal, con una sesión de Supabase independiente de la PWA. El modelo lo proporciona el cliente de IA.

Desde la raíz de la web, con las dependencias de la web ya instaladas, prepara el servidor una vez y recompila tras modificarlo.

```sh
npm ci --prefix mcp
npm --prefix mcp test
```

## Uso personal

Para el proyecto de desarrollo definido en `.env.development`, comprueba el dominio mostrado antes de introducir tu correo y contraseña en la terminal. La sesión queda en el llavero del sistema. No pegues credenciales en el chat.

```sh
npm --prefix mcp run login
npm --prefix mcp run codex
```

El segundo comando abre Codex CLI con el MCP solo para esa conversación. Para consultar el proyecto de producción definido en `.env.production`, añade ` -- --production` a **ambos** comandos. Las sesiones se guardan por separado. El MCP lee esos archivos directamente, sin aplicar sustituciones de Vite ni variantes locales.

> Usa control_gastos para comparar los últimos tres meses completos. Separa cambios de frecuencia e importe, cita los movimientos que explican cada variación y sugiere tres acciones solo si hay evidencia.

El asistente puede consultar categorías y medios de pago con `get_context`, comparar periodos con `get_summary` e inspeccionar las aportaciones con `list_movements`. Las fechas son inclusivas y los importes están en centavos MXN. Se cuentan las mensualidades en el mes de pago. Cada consulta de resumen, movimientos o presupuesto lee el historial completo del hogar para incluir MSI de compras anteriores. Repite el análisis si editaste datos mientras se paginaban.

Cierra Codex y ejecuta `npm --prefix mcp run logout` para cerrar la sesión del MCP. Agrega ` -- --production` si usaste ese entorno.

## Entrega 2.2 en Codex Desktop

Si ya configuraste el servidor, ejecuta `npm --prefix mcp test` para recompilar y vuelve a conectar el MCP en Codex Desktop. El proceso anterior conserva la lista anterior hasta reiniciarse. Comprueba que aparezcan nueve herramientas. Se conserva el mismo comando de arranque y el mismo entorno.

| Pregunta | Herramienta | Cómo interpretar el resultado |
| --- | --- | --- |
| ¿Cuánto queda para despensa este mes? | `get_budgets` con `month` en formato YYYY-MM y categoría opcional | Incluye el mes completo como Presupuestos. Un saldo negativo indica exceso. Un límite nulo indica ausencia de presupuesto. |
| ¿Qué compramos en este ticket? | `get_operation` con el `operation_id` de `list_movements` | Consulta una sola vez cada operación, aunque tenga varios pagos. Usa las descripciones disponibles sin inferir productos faltantes. |
| ¿Qué suscripciones tenemos registradas? | `get_recurring_charges` | Incluye las plantillas activas por defecto. El equivalente mensual de un cargo anual es un promedio. Una proyección no confirma un cobro. |
| ¿Qué mensualidades terminan pronto? | `get_installments` | Los planes activos se ordenan por su última cuota pendiente. Un abono parcial no liquida el corte. Antes del seguimiento de pagos la PWA infiere cobertura por fecha. |

Para recurrentes y MSI puedes filtrar por medio de pago. Sigue `next_offset` hasta que sea nulo. No sumes proyecciones ni saldos de MSI al gasto registrado. Para analizar precios comprueba que cantidades y presentaciones sean comparables.

### Tarjetas y periodos de corte

> ¿Qué pagos de tarjeta tenemos pendientes? Distingue los importes del banco de las estimaciones y dime cuánto falta para cubrir cada mínimo.

`get_upcoming_payments` devuelve el próximo corte con saldo de cada tarjeta y los vencidos que muestra Resumen. Usa `include_overdue: false` para excluir los vencidos. El saldo pendiente ya descuenta abonos e incluye el arrastre que corresponda. El mínimo es parte del saldo. Un mínimo nulo significa que se desconoce. Los cobros proyectados pueden cambiar.

> Desglosa el último corte de mi tarjeta. Separa compras, devoluciones, mensualidades y cargos previstos. Muéstrame aparte las compras cercanas que quedaron fuera del ciclo.

`get_card_period` recibe el `payment_method_id` de `get_context` y, opcionalmente, `closing_date` en formato YYYY-MM-DD. Si omites la fecha, busca el último cierre con datos hasta hoy. Para revisar un documento usa su fecha de corte exacta.

- `registered_net_cents` suma el gasto registrado y las cuotas de MSI del ciclo, descontando ingresos. En un pago dividido se considera solo la parte de la tarjeta. La fecha de una cuota identifica la compra original.
- `projection` identifica recurrentes previstos. `adjacent` identifica movimientos externos al periodo, dentro de los tres días anteriores o posteriores. Ajusta `boundary_days` entre 0 y 7. Ambos quedan fuera del neto registrado.
- `statement` contiene el importe confirmado, el mínimo si se conoce y los abonos registrados. El neto de compras puede diferir por arrastres u otros conceptos. Si `calendar_matches` es falso, revisa el intervalo del documento antes de atribuir cargos a ese corte.
- Sigue `next_offset` hasta que sea nulo. En el detalle de un corte, solo las filas cambian de página. Cuenta el resumen y los abonos una sola vez.

## Alcance y privacidad

Las nueve herramientas son de solo lectura. La cuenta de Supabase conserva sus permisos ordinarios. Usa clientes de confianza. Un cliente en la nube puede transmitir a su proveedor los resultados, incluidos comercios e importes. El proceso local no hace llamadas de inferencia. No hay carga de PDF ni operaciones de escritura en esta versión.

Para otros clientes stdio configura el ejecutable Node y la ruta absoluta a `mcp/dist/index.mjs` como argumento. Puedes ver las rutas con `npm --prefix mcp run codex -- --check`. Este comando solo verifica la configuración. Las pruebas usan datos ficticios y no acreditan permisos RLS en un proyecto real.

## Simulación local de correcciones

La simulación usa un ejecutable independiente. No necesita la sesión del hogar, variables de Supabase ni el llavero. El proceso habitual de Codex Desktop conserva sus nueve herramientas de lectura.

Para preparar una prueba desde cero usa Node 22.21 o posterior, ejecuta `npm --prefix mcp test` y copia `mcp/case.example.json` a `mcp/case.local` solo si todavía no existe una copia local. El ejemplo contiene cifras ficticias. Los importes se expresan en centavos MXN y las fechas son de corte. Solo se modelan ciclos sin comisiones ni MSI, con un ajuste por corte. Si ya hay otro caso en curso, conserva la instantánea junto con su base de datos antes de iniciar uno distinto.

| Comando desde la raíz | Acción |
| --- | --- |
| `npm --prefix mcp run simulate` | Ver el comparativo y generar o recuperar la propuesta pendiente. |
| `npm --prefix mcp run review` | Revisar el borrador en una terminal interactiva, salir, rechazarlo o simular una selección. |
| `npm --prefix mcp run history` | Consultar el historial de la copia local. |

Para probar el protocolo por separado, usa un segundo servidor stdio con Node y los argumentos `/ruta/absoluta/mcp/dist/demo.mjs` y `serve`. Ofrece `propose_changes`, `preview_changes`, `get_proposal` y `get_change_history`. Ninguna herramienta permite confirmar ni cambiar montos. Se comparten los borradores entre ese proceso y la terminal mediante `mcp/simulation.local`. SQLite puede emitir una advertencia experimental en Node 22.

Las propuestas vencen en 30 minutos. Sin observaciones posteriores al corte, la revisión solo cambia descripciones en la copia. Un importe coincidente es evidencia para revisar, por sí solo no confirma el concepto. Las diferencias del PDF frente al total guardado no son una instrucción de pago. Los importes de la captura son referencias para comparar en el momento observado.

Los archivos locales se excluyen de Git. Son datos locales sin cifrado adicional. No adjuntes documentos ni identificadores bancarios a la instantánea. Si se configura un cliente externo, los resultados que solicite podrían enviarse a su proveedor. El historial es de pruebas y no autoriza cambios posteriores en producción.

### Fase 4.2 · Comparación con la captura bancaria

El archivo opcional `scenario.local` complementa el último corte de `case.local`. Si se usa, el simulador conserva su historial en `simulation.local42`, separado del ensayo de descripciones. El servidor de lectura y la PWA siguen funcionando sin estos archivos. Para reproducir un ejemplo sintético en un directorio de trabajo nuevo, usa las copias de `case.example.json` y `scenario.example.json` con sus respectivos nombres locales. No sobrescribas un caso anterior.

- Los importes son centavos MXN. `bankDue` y `bankUsed` son referencias observadas en el banco. El simulador no calcula a partir de ellas. El saldo del PDF y el total guardado permanecen bloqueados.
- Incluye las compras posteriores al corte hasta la fecha de la captura. `recorded` conserva el valor del registro. Si la captura permite identificar una compra, `observed` permite ensayar su corrección. Cada compra o abono usa una referencia única. El ejemplo solo admite abonos posteriores que aún no se habían registrado.
- `npm --prefix mcp run simulate` muestra el impacto total propuesto. `npm --prefix mcp run review` permite seleccionar filas y comprobar su efecto antes de aceptar en la copia. Para simular un abono se toma el saldo del PDF y se descuenta el abono una vez. El saldo utilizado se estima sumando las compras posteriores. No se vuelve a sumar el IVA ni se parte de un importe ya reducido por el pago.
- El reembolso solo interviene en una segunda proyección. No se registra de nuevo. Las diferencias son el valor calculado menos la cifra bancaria. Una diferencia nula no demuestra que se haya procesado el reembolso.
- El cálculo presupone que no faltan otros movimientos que afecten el saldo. Los resultados son comparativos históricos, no una indicación de pago. Los cálculos permanecen en el simulador y no añaden campos a la PWA.
