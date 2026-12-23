# 💰 Control de Gastos — Web

[Roadmap del proyecto](docs/roadmap.md)

Versión **web** del control de gastos personal. Se conecta a la **misma base de datos Supabase** que la app móvil (`../cotrol-gastos`), con las **mismas tablas, políticas RLS y usuario**: registras algo en el móvil y aparece aquí, y al revés.

- **Stack:** React 19 + Vite 8 + TypeScript
- **Estilos:** [Tamagui](https://tamagui.dev) v2 usando el **mismo `tamagui.config.ts`** que la app móvil (tokens base compartidos)
- **Datos/Auth:** `@supabase/supabase-js` (cliente de navegador, sesión en `localStorage`)
- **Navegación:** `react-router-dom` (SPA)
- **Iconos:** `react-icons/io5` (Ionicons 5, misma familia que el móvil) · **Gráficas:** SVG propio (sin dependencias)
- **Tema:** claro y oscuro

## Funcionalidades (paridad con la app móvil)

| Móvil | Web |
| --- | --- |
| Login / registro (email + contraseña) | `/login`, `/registro` |
| Dashboard: balance, ingresos/gastos, dona por categoría, presupuestos, calendario de tarjeta recomendada con días de financiamiento | `/` (Resumen) + movimientos recientes |
| Movimientos: búsqueda, filtros (tipo, categorías, método de pago, pendientes), totales y agrupación colapsable por mes o por periodo de facturación (con una sola tarjeta de crédito filtrada) | `/movimientos` |
| Alta / edición de movimiento (comercio, concepto, monto, categoría, requiere desglose, fecha, nota) + recomendador de tarjeta | Modal «Nuevo movimiento» |
| Fecha de pago de tarjetas: días de gracia naturales o hábiles (con calendario CNBV) o día fijo del mes | Ajustes → Métodos de pago |
| Compras a Meses Sin Intereses: compra informativa en su mes y parcialidad contada en su mes de pago | Check «Comprar a meses sin intereses» en el alta |
| Compromisos recurrentes (servicios, renta, suscripciones) y saldos MSI | `/compromisos` (pestañas MSI / Recurrentes) |
| Proyección de MSI y servicios por corte de cada tarjeta | Acordeón de «Periodos» en Movimientos |
| Detalle del movimiento (incluye ubicación con enlace a mapas); edición inline con candado y guardado explícito en la web | `/movimientos/:id` (página completa) y side peek en la misma pestaña |
| Desglose de ticket (ítems, sugerencias de compras pasadas, cierre rápido) | Modal «Desglosar ticket» |
| Presupuestos mensuales por categoría con progreso | `/presupuestos` |
| Ajustes: perfil y accesos | `/ajustes` |
| Categorías, grupos con estilo compartido y clasificaciones configurables | `/ajustes/categorias` |
| Métodos de pago (CRUD propio) | `/ajustes/metodos-de-pago` |
| — (solo web) | DevTools: playground de notificaciones web push en `/ajustes/devtools` |
| Selector de periodo (mes, rango, todo el historial) | Modal de periodo, compartido entre pantallas |

Diferencias propias de la web: layout con barra lateral (iconos en pantallas chicas), diálogos en lugar de pantallas modales, inputs de fecha nativos, geolocalización del navegador (best-effort, solo al crear), detalle en side peek (página completa al abrir en otra pestaña; con animación de entrada y salida), edición inline del detalle (bloqueada por defecto; se guarda o descarta en lote; toda la fila acepta el clic, el tipo de movimiento es fijo y el foco resalta la fila completa con caret visible) y refresco automático al volver a la pestaña.

> La lógica de recomendación de tarjetas está documentada en
> [`docs/recomendacion-tarjetas.md`](docs/recomendacion-tarjetas.md).

## Aviso de posibles duplicados

Al crear un movimiento, la web y la app móvil comparan el borrador con las operaciones cargadas del hogar. En la web esto incluye captura manual, dictado y escaneo. Se muestra la coincidencia más fuerte con sus motivos, fecha, importe, autor y métodos de pago. En la web puedes abrir el movimiento existente en otra pestaña y conservar el borrador.

El [motor compartido](src/utils/duplicateDetection.ts) considera solo operaciones del mismo tipo a tres días de distancia como máximo. Usa la fecha de compra y el total original, incluso para MSI o pagos divididos. Excluye proyecciones y abonos. La puntuación mide similitud y no representa una probabilidad estadística.

| Campo | Puntos |
| --- | --- |
| Importe | 35 si es exacto, 25 hasta $1 de diferencia, 15 hasta el 1 % del importe registrado con tope de $5. Fuera de esos márgenes se descarta. |
| Fecha | 25, 18, 10 o 5 para diferencias de 0, 1, 2 o 3 días naturales. |
| Comercio | 20, 17, 13 u 8 desde 100 %, 90 %, 80 % o 70 % de similitud. Se normalizan acentos, signos, espacios y el alias Wal-Mart. Se compara también sin importar el orden de las palabras. |
| Pago | 10 por el mismo método o por el mismo reparto de importes entre métodos, 5 por coincidencia parcial. |
| Concepto | 5 al alcanzar 90 % de similitud con un concepto registrado. |
| Categoría | 5 si coincide con alguna categoría de la operación. |

Con **80–89** puntos aparece un aviso. Desde **90** se solicita confirmación antes de guardar. Cancelar conserva el formulario. Si ambos comercios tienen nombre y su similitud es inferior al 70 %, se omite el aviso. Las coincidencias de 70–79 se muestran únicamente en la revisión del historial. Los campos vacíos no suman puntos.

El análisis es local y se limita a la última lectura disponible. Dos dispositivos pueden registrar el mismo gasto antes de sincronizarse. La detección no elimina ni fusiona movimientos.

### Revisar el historial desde Movimientos

En **Movimientos**, pulsa el botón de tres puntos junto a **Filtros** y elige **Duplicados**. En móvil, las acciones se abren en una hoja inferior. Al abrir, el análisis incluye todas las operaciones cargadas del hogar con puntuación de al menos 70. Los pares se ordenan de mayor a menor coincidencia y se muestran de doce en doce. Cada combinación aparece una sola vez. Si hubo un error al cargar el historial, reintenta la carga antes de revisar.

- **Vista actual** conserva los pares donde al menos un movimiento aparece en los resultados actuales, incluso si el otro queda fuera del periodo, búsqueda o filtros. Las parcialidades visibles remiten a la operación original.
- **Comparar** muestra las dos operaciones, sus autores, fechas de registro, pagos, plazos MSI, conceptos, categorías, cantidades, precios y notas. Las diferencias se muestran primero en columnas A y B. Los datos compartidos aparecen una sola vez en **En común**. La puntuación por concepto o categoría se concede una vez si existe una coincidencia entre ambos desgloses.
- **Abrir A** y **Abrir B** llevan a los movimientos originales. En la web se abren en otra pestaña. En la app móvil se cierra la revisión para navegar al detalle.
- **Son diferentes** guarda el descarte para todos los integrantes del hogar. El par vuelve a evaluarse si cambia cualquiera de las operaciones. **Restaurar pares ocultos** revierte todos los descartes del hogar.
- **Eliminar A** y **Eliminar B** piden confirmación antes de enviar la operación elegida a la papelera.

## Papelera de movimientos

En la web abre **Movimientos → Acciones de movimientos → Papelera**. En Expo entra en **Movimientos → Duplicados y papelera → Abrir papelera**. Pulsa **Recuperar** para devolver al historial la operación completa con sus pagos, conceptos y planes MSI. La papelera es compartida por el hogar y no tiene purga automática. No recupera registros borrados físicamente antes de la migración.

Antes de publicar los clientes, aplica [la migración de papelera](supabase/migrations/20261221190000_operation_trash.sql) y vuelve a compilar y desplegar la función `web-push`. La función usa permisos de servicio y debe excluir expresamente las operaciones eliminadas.

### Pruebas de integración

[GitHub Actions](.github/workflows/verify.yml) ejecuta las pruebas web, la compilación de producción y la prueba SQL en cada envío y solicitud de cambios. Para reproducir la prueba en una base **local** con las migraciones aplicadas, usa Docker y Supabase CLI desde la raíz de este repositorio.

```bash
supabase db start
docker exec -i supabase_db_control-gastos-web psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/history.sql
```

La [prueba SQL](supabase/tests/history.sql) crea dos usuarios temporales y ejecuta las operaciones con el rol autenticado. Comprueba dos páginas de 1,002 pagos en total, aislamiento entre hogares, versiones, descartes y recuperación de un pago dividido con MSI. Al terminar revierte todos los datos de prueba.

## Exportar movimientos en la web

En **Movimientos**, selecciona el periodo y aplica la búsqueda y los filtros. Abre el menú de tres puntos y pulsa **Exportar**, revisa el resumen y elige **Excel (.xlsx)** o **CSV**. Para exportar todo, selecciona **Todo el historial** y limpia los filtros. La descarga está disponible cuando hay resultados y el historial se cargó correctamente.

Se incluyen todos los grupos, aunque estén contraídos. Los filtros de categoría y búsqueda seleccionan operaciones con su desglose completo. Al filtrar por método de pago se exportan únicamente las partes pagadas con los métodos elegidos.

- Suma **Impacto en balance** para reproducir el total de Movimientos. Los ingresos suman y los gastos restan. En Meses, la compra informativa a MSI tiene impacto cero y cada parcialidad cuenta en su vencimiento.
- En Periodos, el rango selecciona cortes completos de la tarjeta. Se incluyen la primera parcialidad que representa la compra, las siguientes parcialidades y los recurrentes proyectados del ciclo.
- Una operación dividida puede ocupar varias filas. **ID operación** une los pagos y los artículos. **ID pago** identifica el pago al que pertenece cada parcialidad.
- Excel incluye la hoja **Movimientos** y, cuando hay artículos, **Desglose**, con cada concepto original una sola vez por operación. El CSV usa UTF-8 con BOM y comas. Su columna **Artículos de la operación** repite el ticket en cada fila asociada. Los subtotales de artículos describen la compra completa y se consultan por separado del balance.

La aplicación genera el archivo en el navegador. ExcelJS se carga bajo demanda al descargar un libro. El archivo incluye notas y autores, por lo que conviene revisar su contenido antes de compartirlo.

## Cargos recurrentes y MSI

La regla es **una fila por compra/servicio, nunca una fila por mes futuro**. El calendario
se deriva en el cliente (`src/utils/installments.ts`, `src/utils/recurringCharges.ts` y
`src/utils/paymentPeriods.ts`).

| Concepto | Dónde vive | Cómo se proyecta |
| --- | --- | --- |
| Compra a MSI | `transactions` con `purchase_type = 'installments'`, `installments_count`, `installments_start_date`, `installments_paid`, `installments_settled_at` | Se reparte `amount` en parcialidades exactas (sin perder centavos). La compra se muestra como fila informativa en su mes; la primera parcialidad cae en el pago del corte que contiene la compra y las siguientes avanzan mes a mes. |
| Servicio/suscripción | Tabla `recurring_charges` (`amount`, `frequency`, `charge_day`, `start_date`, `end_date`, `active`) | Se generan ocurrencias mensuales/anuales. Con tarjeta de crédito se mapean al corte y fecha límite de pago; con débito/efectivo, al mes natural. |

Consecuencias en los totales:

- La compra a MSI aparece en su mes como **fila informativa**: monto total atenuado y **sin
  sumar** al balance, al donut ni a presupuestos.
- Cada parcialidad se cuenta en el **mes de su fecha de pago**. En Movimientos y Resumen se
  muestra como `MSI n/N`; la primera puede caer en un mes posterior al de la compra.
- En Resumen, Movimientos y Presupuestos los importes de detalle se escalan a la parcialidad
  que vence en el mes (`getEntryCategoryAmounts` en el ledger web), para no contar el total de
  la compra de golpe.
- Antes del primer corte confirmado de una tarjeta, el avance de MSI se estima por
  vencimiento y por `installments_paid`. A partir de ese corte, los pagos confirmados
  actualizan el avance. «Liquidar» cierra el plan (`installments_settled_at`) y deja de
  proyectar el saldo.
- Las proyecciones **no crean filas** en la base; el saldo de cada mes incluye las
  parcialidades y cargos recurrentes que vencen en ese mes.

### Agrupación por periodos de pago

Con una sola tarjeta de crédito filtrada, la vista «Periodos» selecciona estados de cuenta
por su **fecha de corte**. Cada grupo incluye el ciclo completo y muestra la fecha límite
de pago, incluso cuando el ciclo empieza en el mes anterior o vence en el siguiente.

- **Mes/rango:** muestra los periodos cuyo corte cae en el rango y todas las compras
  de su ciclo.
- **Todo el historial:** muestra todo el historial real y las parcialidades MSI completas
  (plazo finito). Los compromisos recurrentes se proyectan **solo 12 meses** desde el mes
  actual; no se inventan cargos recurrentes del pasado ni se proyectan servicios a 2031.
- Los filtros de categoría, búsqueda, tipo y pendientes también se aplican a las
  proyecciones.

### Cambio en gastos

Resumen destaca una sola categoría o comercio con el mayor cambio en pesos en la misma
dirección que el total. Por ejemplo, si un comercio sube $40 y otro baja $10, el aumento
neto es $30. El detalle permite abrir los movimientos de ambos periodos y, en la web,
alternar entre el grupo destacado y todos los gastos. El importe por categoría corresponde
solo a su parte del ticket. En comercios, una operación dividida cuenta como una compra.
Cuando hay mensualidades en un intervalo se omite su promedio por compra.

El mes en curso se compara hasta el mismo día disponible del anterior. Los meses cerrados
se comparan completos, y los rangos personalizados con el intervalo anterior de igual
duración. Se omiten fechas futuras. Sin gastos comparables en ambos periodos, con todo
el historial seleccionado o ante un error de carga, no se destaca ninguna causa.

### Gráficas en la web

En **Resumen → Cambio en gastos → Ver detalle**, elige **Todos los gastos** si aparece
un comercio o categoría destacados. **Ritmo de gasto** compara el acumulado por día
desde el inicio de cada periodo. Para intervalos largos se muestran hasta 31 puntos,
con el acumulado al final de cada tramo. Un guion indica que ese día no existe en uno
de los periodos. **Por categoría** muestra los cinco cambios de mayor importe absoluto.
**Ver importes** incluye todas las categorías, incluso el gasto sin clasificar.

En **Compromisos → MSI y recurrentes**, despliega la estimación de seis meses en las
pestañas MSI o Recurrentes. Respeta el filtro de tarjetas. La altura de cada columna
representa los vencimientos programados del mes, incluidos los ya cubiertos. Usa las
fechas de los cortes confirmados cuando coinciden y omite vencimientos posteriores
a una liquidación anticipada. Los recurrentes activos se calculan con el importe
configurado, incluidos los variables. Los anuales entran completos en su mes de pago.
El total de tarjeta, los abonos y los movimientos ordinarios quedan fuera de esta suma.

Las gráficas se cargan bajo demanda y comparten el componente visual del sandbox.
Los ejemplos del catálogo usan datos ficticios. La aplicación utiliza el historial y
los compromisos de `useData()` sin consultas adicionales.

### Registro de abonos

En **Compromisos → Pagos de tarjetas**, selecciona **Registrar pago** en la tarjeta.
La primera vez, compara el total estimado y la fecha límite con tu estado de cuenta.
Puedes ajustar ambos, añadir el mínimo o confirmar el corte sin registrar un pago.
Si el corte ya está confirmado, elige el saldo pendiente, el mínimo restante (si se
conoce y es menor que el saldo) u otro importe. Revisa la fecha y pulsa **Guardar pago**.
Esto registra un pago que ya hiciste en el banco.

Tras la fecha límite, si los abonos acumulados cubren el mínimo registrado, **Resumen**
muestra cuánto saldo financiado incluye el siguiente pago estimado, incluso sin compras
nuevas. El cálculo usa los abonos registrados y no acredita que el pago haya sido puntual.
Sin mínimo registrado o con mínimo pendiente se conserva el aviso de vencimiento.
Al confirmar el nuevo corte, escribe el total del banco, incluido el saldo anterior.
Ese importe sustituye la estimación. Los cortes anteriores con abonos parciales quedan
como historial. Los cortes sin abonos o con un mínimo registrado aún pendiente siguen en revisión.
No se estiman intereses ni se crean gastos por trasladar un saldo.

El consumo del próximo corte forma parte de la estimación. Desde el detalle puedes revisar
los cortes anteriores y corregir pagos. Usa **Pago manual** para un corte que no
aparezca en la lista.

`card_statements` guarda el importe, la fecha límite y el
pago mínimo opcional del estado de cuenta. `card_payments` guarda cada abono, que reduce
tanto el saldo pendiente como el importe que falta para cubrir el mínimo. El saldo
pendiente alimenta Resumen y los recordatorios. Movimientos
muestra el abono y el saldo en el encabezado del periodo y calcula sus totales a partir
de las compras y las parcialidades.

Aplica las migraciones de pagos antes de actualizar la web y la función de recordatorios.

### Tarjetas departamentales

El tipo **Departamental** permite registrar compras, MSI y fechas de corte/pago
para tarjetas como Liverpool. Estas tarjetas se excluyen de la recomendación
diaria y de los rangos del calendario. La migración
`20261102090000_departmental_payment_methods.sql` agrega el tipo y reclasifica
los métodos de crédito cuyo nombre empieza con «Liverpool», sin cambiar sus
identificadores, compras ni configuración de pago. Aplica las migraciones con
`supabase db push` al entorno correspondiente antes de guardar este nuevo tipo.

### Fechas de pago de tarjetas

La fecha límite **no se guarda**: se calcula a partir del corte y de la
configuración de pago (días de gracia o día fijo del mes).

| Dato | Significado |
| --- | --- |
| `closing_day` | Día de corte. Nunca se mueve. |
| `due_day` | Día fijo de pago (1–31). Si existe, sustituye a los días de gracia. |
| `grace_days` | Días entre el corte y el pago (0–60). Solo aplica si `due_day` es null. |
| `grace_days_type` | `natural` o `business` (días hábiles bancarios). Solo aplica si `due_day` es null. |
| `cardholder_name` | Titular de la tarjeta. |

Reglas del motor (`src/utils/bankingDates.ts`):

- **Día fijo:** pago = primer día `due_day` posterior al corte. La fecha es exacta: no se recorre por fin de semana ni festivo.
- **Días de gracia:** pago = corte + `grace_days`. Si cae en inhábil, se mueve al siguiente día hábil.
- Días hábiles = lunes a viernes, excluyendo fines de semana y días inhábiles bancarios.
- Los días inhábiles se leen de la tabla global `holidays` (calendario CNBV, México).
- No se ajusta el corte ni se suman días por zona horaria.

El seed incluye 2024–2035; 2026 usa el calendario oficial de la CNBV y los demás años se
generan con las mismas reglas. Se pueden agregar cierres extraordinarios manualmente en
`holidays`.

Migraciones: `supabase/migrations/20261019163800_msi_recurring_charges.sql`,
`20261019184444_card_grace_days_holidays.sql`,
`20261019190000_seed_holidays_2031_2035.sql`,
`20261024090000_shared_households.sql` y
`20261030120000_payment_methods_fixed_due_day.sql`. La segunda agrega los días de gracia,
crea el calendario CNBV y elimina el `due_day` original después del backfill; la última
reintroduce `due_day` como día fijo de pago opcional (sin ajuste a día hábil). La de
hogares introduce el **espacio compartido**: cada usuario tiene un hogar (`households`) y
todos los datos llevan `household_id`; las políticas RLS permiten ver y editar lo del mismo
hogar. La web es la fuente principal del esquema; el móvil consume la misma base de datos.

### Espacio compartido (hogar)

- Al registrarse, cada cuenta recibe un hogar personal con un **código de invitación**.
- En **Ajustes → Espacio compartido** puedes copiar el código, generar uno nuevo, unirte
  con el código de otra persona o salir del espacio.
- Al unirte, tus datos personales se **mueven** al hogar compartido (no se pierden). Solo
  se permite si aún no compartes tu hogar con otra persona.
- A partir de ahí, ambos ven y editan movimientos, categorías, medios de pago, presupuestos
  y compromisos. `user_id` se conserva como autor del registro.

```bash
supabase db push        # aplica las migraciones al proyecto vinculado
```

> `npm run dev` usa el proyecto Supabase de `.env.development`; `npm run build` usa el de
> `.env.production`. Si un cambio no aparece en desarrollo, verifica contra qué proyecto
> está vinculada la CLI con `supabase migration list`.

### Captura rápida sin conexión (PWA)

Abre la app en línea una vez con tu sesión iniciada y espera a que carguen los medios de pago.
Desde Ajustes abre **Captura rápida sin conexión** y guarda `/captura.html` como favorito.
También hay un acceso directo **Registrar movimiento** en plataformas compatibles.
En producción, si falla la navegación por falta de red, el service worker muestra una pantalla ligera con el botón flotante **+**. Al pulsarlo se abre el formulario local. Si la app ya estaba abierta, el mismo botón **+** abre la captura sin conexión.

La captura admite gastos e ingresos de un solo pago. Usa un catálogo local y guarda los
pendientes en IndexedDB. Cada alta conserva el mismo UUID hasta que `save_operation`
lo confirma. El navegador puede intentar el envío en segundo plano con el token de acceso
temporal mientras sea válido. Si no admite Background Sync o la sesión caducó, abre
la captura o la app con internet y la misma cuenta y hogar. Cerrar sesión borra el catálogo
y el acceso del worker, pero conserva los pendientes. Borrar los datos del sitio elimina
los movimientos que todavía no se hayan enviado.

Para probar la caché usa `npm run build` y `npm run preview`. El servidor de desarrollo
no registra automáticamente el service worker.

### Escaneo de tickets (PWA)

Al final del formulario de gasto nuevo, **Escanear ticket** abre una hoja inferior. Toca la zona de carga para tomar o seleccionar una foto, o arrastra una imagen desde el escritorio. La hoja muestra la vista previa y el estado del análisis al pulsar **Procesar**. Revisa las sugerencias de comercio, fecha, monto y categoría, y confirma el método de pago antes de guardar. Si el escaneo falla, puedes reintentar con la misma foto o continuar con la captura manual.

El escaneo selecciona una tarjeta cuando su terminación coincide con un único método y
abre el reparto automáticamente cuando detecta varios pagos. Los campos rellenados
por IA muestran el borde de acento y el icono de IA. Completa los métodos e importes
pendientes y revisa que sumen el total antes de guardar. Si la categoría requiere
desglose, el formulario abre los artículos detectados para revisarlos al guardar el
movimiento. También ofrece el desglose al detectar artículos de varias categorías.

La función `scan-receipt` verifica la sesión, consulta las categorías de gasto del espacio con RLS y envía al modelo una clave temporal y la etiqueta completa de cada categoría, como **Mascotas · Salud** o **Despensa**. El navegador convierte la foto a JPEG y limita su lado mayor a 1800 px, con reducciones adicionales si hace falta para enviarla en 2 MiB o menos. La foto se procesa sin guardarla. La migración limita a seis solicitudes por usuario y minuto.

Para activar la función en el proyecto de Supabase vinculado:

1. Configura `RECEIPT_MODEL_TOKEN` en **Edge Function Secrets** con la clave del proveedor
   (por ejemplo la API key de Google AI Studio). Es el **único secreto** del escáner: el
   endpoint, el modelo y los parámetros viven en los presets del código.
2. Elige el proveedor editando `activeProvider` y, si hace falta, el preset dentro de
   `providers` al inicio de `supabase/functions/scan-receipt/index.ts`. Cada preset define
   endpoint, modelo, límite de tokens, modo JSON y esfuerzo de razonamiento, así que cambiar
   de proveedor es cambiar esa línea, ajustar el token y desplegar:

   | `activeProvider` | Servicio | Endpoint | Modelo por defecto |
   | --- | --- | --- | --- |
   | `gemini` | Google AI Studio | `generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.5-flash-lite` |
   | `groq` | Groq | `api.groq.com/openai/v1` | `qwen/qwen3.8-27b` |
   | `local` | Servidor propio | `llm.reyneerperez.workers.dev/v1` | `unsloth/qwen3-vl-8b-instruct` |

3. Aplica la migración con `supabase db push` y despliega la función con `supabase functions deploy scan-receipt`.
4. Prueba un ticket en **Nuevo movimiento**. El proveedor debe aceptar imágenes JPEG como
   `image_url` con datos base64 en la ruta de chat y devolver el JSON que describe
   `systemPrompt`.

Los secretos son por proyecto: si usas los entornos de desarrollo y producción, repite la
configuración en ambos.

Si un escaneo falla, la función registra en sus logs el estado y el cuerpo de la respuesta
del proveedor, el `finish_reason` y el JSON crudo cuando no se puede interpretar. Revísalos
en **Supabase Dashboard → Edge Functions → scan-receipt → Logs** o con
`supabase functions logs scan-receipt`.

### Notificaciones web push (DevTools)

**Ajustes → DevTools** (`/ajustes/devtools`) es un playground para probar notificaciones:

- Solicita permiso, registra `/sw.js` y muestra si el contexto es seguro (HTTPS o localhost).
- Permite editar todos los parámetros de `NotificationOptions` (título, cuerpo, icono,
  badge, imagen, `dir`, `lang`, `tag`, `renotify`, `requireInteraction`, `silent`,
  `vibrate`, `timestamp`, `actions` y `data`) y ver el payload antes de enviarlo.
- «Simular push» manda el payload por `postMessage` al mismo manejador `push` del service
  worker que usaría un servidor real; «showNotification» aísla el service worker.
- Administra la suscripción `PushManager` (clave VAPID, endpoint y claves `p256dh`/`auth`) y
  puede generar un par VAPID de prueba en el navegador. La clave privada solo se muestra una
  vez y es para un servidor de pruebas.
- El registro de eventos muestra `push`, clic, cierre y errores; `data.url` abre o enfoca una
  ruta al hacer clic y `data.actionUrls` permite una URL por acción.

**Envío real al espacio** usa una notificación fija de prueba. Se envía a los dispositivos
activados desde Ajustes por los miembros actuales, incluido quien envía. Los interruptores de
avisos automáticos no afectan la prueba. El resultado distingue los envíos aceptados por el
servicio push, suscripciones caducadas y fallos. En iPhone y iPad se activa desde la PWA
añadida a la pantalla de inicio.

#### Activar Web Push en Supabase

1. Aplica las migraciones de Web Push en el proyecto del entorno. Las migraciones
   incluyen la creación de los trabajos de Cron.
2. Genera un par VAPID estable por entorno, por ejemplo con `npx web-push generate-vapid-keys`.
   Configura `VITE_VAPID_PUBLIC_KEY` en el build web. Configura en Supabase Edge Functions
   `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` con el mismo par, `VAPID_SUBJECT` con un correo
   de contacto en formato `mailto:`, y `WEB_PUSH_CRON_SECRET` con un secreto aleatorio
   (por ejemplo, `openssl rand -hex 32`). La clave privada y el secreto de Cron viven en
   el servidor.
3. Compila la función con `npm run build:web-push` y despliega `supabase functions deploy web-push`
   contra el mismo proyecto. Repite el build cuando cambie la función o el motor de pagos
   y recomendación. El bundle generado incluye las utilidades compartidas de la web.
4. En Supabase Vault crea dos secretos: `web_push_project_url` con la URL base del proyecto
   y `web_push_cron_secret` con el mismo valor de `WEB_PUSH_CRON_SECRET`.
5. En Ajustes activa cada dispositivo y sus preferencias. Desde DevTools envía una prueba
   para comprobar la entrega con la PWA cerrada y la navegación al tocar el aviso.

Cron revisa cada diez minutos en PostgreSQL. Llama a la función solo si Vault está
configurado y hay un espacio en su ventana de envío con un destinatario suscrito al
tipo de aviso correspondiente. **Recordatorios de corte y pago** usa la preferencia de
pagos existente. A partir de las 9:00 a. m. del hogar, el día del corte se envía un aviso
por tarjeta y dispositivo si hay saldo estimado y el corte sigue sin confirmar. Al tocarlo
se abre el periodo en Compromisos para revisar el estado de cuenta y confirmar el corte.
Los avisos de vencimiento se mantienen el día anterior y el mismo día si queda saldo.
La tarjeta recomendada se revisa a partir de las 10:00 a. m. La primera revisión registra la tarjeta
vigente para compararla con futuras revisiones. Las preferencias se guardan por usuario
en `user_preferences` y la zona horaria de cada espacio empieza en `America/Merida`.

## Sistema de diseño

La web inicia en modo oscuro. **Ajustes → Apariencia** guarda la elección en este navegador.
La web y el catálogo local (`/sandbox/`) usan `src/constants/webTheme.ts` para la paleta,
los métodos de pago y la escala de curvas. Los temas comparten estructura y espaciado.
Los tokens base siguen en `src/tamagui.config.ts`. Para iconos y SVG usa la paleta web,
y para sus fondos usa `translucent`, que admite tanto variables CSS como colores de categorías.

| Uso | Claro | Oscuro |
| --- | --- | --- |
| Marca | `#538FA8` | `#538FA8` |
| Acento de texto | `#33667C` | `#8CC5DB` |
| Ingresos | `#30684F` | `#98D6B4` |
| Gastos | `#A73732` | `#FF9D90` |
| Crédito | `#88679F` | `#C3A1D9` |
| Débito | `#B45729` | `#EDA371` |
| Aviso | `#B66C19` | `#EDC172` |

- Los avisos de texto pequeño usan `warningText` para conservar contraste.
- Los radios de controles compactos, campos, tarjetas, paneles y diálogos son 16, 20, 32, 40 y 48 px.
- **Altura de controles:** `44px` (`CONTROL_HEIGHT`) para inputs, selects y botones.
- **Tipografía:** Inter con la jerarquía `TYPO` (`screenTitle`, `section`, `cardTitle`,
  `body`, `caption`, `micro`, `label`, `amount`).
- **Foco:** los campos usan el borde neutro de `focusRing` y los controles sin caja usan `focusOutline`.
- **Fechas:** `DateField` (escritura `DD/MM/AAAA` + calendario nativo) en todos los formularios.
- **Movimiento:** transiciones CSS suaves (`CSS_TRANSITION`) y animaciones de entrada de
  modales/popovers, respetando `prefers-reduced-motion`.

> `tamagui.config.ts`, `constants/theme.ts` y `components/ui/Card.tsx` son archivos
> compartidos con la app móvil: si cambias la paleta o los radios, replica el cambio allí.

### Interacciones y confirmaciones

El [laboratorio de interacciones](http://localhost:5173/sandbox/#interacciones) permite
simular un abono, comparar los temas y probar la navegación por teclado. Usa las mismas
piezas que la aplicación. Los datos del ejemplo se quedan en el navegador.

| Necesidad | Componente o patrón |
| --- | --- |
| Acción principal o secundaria | [Button](src/components/ui/Button.tsx) admite icono, carga y estado deshabilitado. |
| Una acción para toda la fila | [ActionRow](src/components/ui/ActionRow.tsx) ofrece título, subtítulo e icono. Usa `expanded` para contenido desplegable. |
| Enlace a un movimiento | [TransactionLink](src/components/ui/TransactionLink.tsx) mantiene el contexto de origen al abrir el detalle. |
| Elegir una opción | [SegmentedControl](src/components/ui/SegmentedControl.tsx) usa tamaño `sm` para filtros y `md` para grupos que pueden ocupar varias líneas. |
| Comparar importes | Agrupa [Metric](src/components/ui/Metric.tsx) en `.balance-summary` y añade `.metric-pair` para dos importes equivalentes. |
| Identificar un estado | [StatusBadge](src/components/ui/StatusBadge.tsx) combina texto y color. Usa [PaymentStatus](src/components/commitments/PaymentStatus.tsx) para las reglas de cortes. |
| Confirmar una operación | Llama a `useFeedback()` al preparar el formulario y ejecuta la función que devuelve después de guardar con éxito. Los errores permanecen en el formulario con `FormError`. |

Los tiempos y curvas se definen en [interactions.css](src/styles/interactions.css).
`CSS_TRANSITION` usa la misma transición desde Tamagui. Elige el efecto según la acción.

- `ui-press` responde a la presión de un control. En controles Tamagui con `role="button"` usa `buttonKeys` para Enter y Espacio. En botones nativos el navegador ya proporciona esa activación.
- `ui-fade` cambia una cifra sin mover su etiqueta. Usa una clave en el texto que se actualiza y conserva montados el formulario y la lista.
- `ui-reveal` presenta un bloque de detalle y `ui-pulse` destaca una selección pequeña. Evita animar cada fila de un historial.
- `ProgressBar` anima su relleno automáticamente. La proporción va de 0 a 1 y los valores mayores indican un exceso.
- Mantén el significado de cada acción con movimiento reducido. La prueba de humo comprueba la selección con teclado, ambos temas, el aviso de éxito y la vista móvil.

### Botones de captura asistida

Usa [AssistedAction](src/components/ui/AssistedAction.tsx) para ofrecer otra forma de
rellenar un formulario. Consulta los ejemplos en [Botones del catálogo](/sandbox/#botones).
«Dictar movimiento» aparece al crear un movimiento. «Escanear ticket» requiere un gasto
nuevo y un espacio compartido disponible. Ambas acciones permiten revisar los datos antes
de guardar. Reserva el botón principal para confirmar el formulario.

- Combina un icono de 16 px con un verbo en infinitivo y su objeto. Usa el mismo texto como nombre accesible.
- Agrupa las acciones con separación `$sm` y permite el salto de línea. El alto mínimo es 36 px o 44 px con puntero táctil.
- El borde usa la marca y el texto usa el acento del tema. Al pasar el cursor o abrir el diálogo se tiñe el fondo. El foco de teclado muestra el contorno global.
- Usa `expanded` para indicar si el diálogo está abierto y `ref` para devolver el foco al cerrarlo. El botón nativo admite Enter y Espacio sin enviar el formulario.
- Mientras se guarda, pasa `disabled`. La actividad de lectura o escucha se comunica dentro del diálogo.

## Requisitos

- Node.js 20.19+ (recomendado 22)
- Chrome para la prueba de humo (`npm run smoke`; también acepta `CHROME_BIN`)

## Puesta en marcha

```bash
npm install
npm run dev      # http://localhost:5173
```

### Acceso desde la red local

Si ya tienes Vite corriendo en el puerto 5173, detén ese proceso y arráncalo de nuevo con:

```bash
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Desde un dispositivo conectado a la misma red Wi-Fi, abre `http://IP_DE_TU_MAC:5173`.
Vite muestra la dirección bajo `Network` al arrancar. Con `--strictPort`, el comando
da un error si el puerto 5173 está ocupado.

### Variables de entorno

Las credenciales de Supabase se leen con el prefijo `VITE_` que exige Vite
(`VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`). Se usa **un archivo por modo**, que Vite
carga automáticamente según el comando:

| Archivo | Cuándo se carga | Proyecto Supabase |
| --- | --- | --- |
| `.env.development` | `npm run dev` | Desarrollo |
| `.env.production` | `npm run build` / `npm run preview` | Producción |

Ninguno se versiona (`.gitignore`); usa `.env.example` como plantilla:

```bash
cp .env.example .env.development
cp .env.example .env.production
```

Los valores de desarrollo son las **mismas credenciales** que la app móvil, solo cambia el
prefijo. Para regenerar `.env.development` desde el proyecto móvil:

```bash
sed -e 's/^EXPO_PUBLIC_SUPABASE_URL=/VITE_SUPABASE_URL=/' \
    -e 's/^EXPO_PUBLIC_SUPABASE_KEY=/VITE_SUPABASE_ANON_KEY=/' \
    ../cotrol-gastos/.env > .env.development
```

> ⚠️ **Ojo al tocar `vite.config.ts`:** el plugin de Tamagui define `envPrefix: ['TAMAGUI_']`, lo que impide que las variables `VITE_*` lleguen al cliente. Por eso el config declara `envPrefix: ['VITE_']` explícitamente. Si algún día las variables aparecen como `undefined`, revisa esa línea.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck (`tsc -b`) + build de producción en `dist/` |
| `npm run typecheck` | Solo typecheck |
| `npm run preview` | Sirve `dist/` para probar el build |
| `npm run test` | Tests de fechas bancarias, periodos y proyecciones (Vitest) |
| `npm run smoke` | Prueba de humo en Chrome real: login, shell, las 4 pantallas, modales y layout móvil |
| `npm run lint` | oxlint |

`npm run smoke` necesita el dev server corriendo. Inyecta una **sesión simulada** en `localStorage` para poder verificar las pantallas privadas (las consultas a Supabase fallan a propósito: valida render y layout, no datos).

## Estructura

```
src/
  main.tsx                 # TamaguiProvider (tema local) + fuente Inter
  App.tsx                  # Rutas + providers (Auth, Period, Filters, Data, Modals)
  tamagui.config.ts        # ⚠️ copia del de la app móvil (design system compartido)
  components/
    layout/AppShell.tsx    # sidebar + cabecera + contenido
    ui/                    # Card, Button, Field, Modal, Icon, CategoryIcon,
                           # SearchSelect (combobox con búsqueda), DateField,
                           # MonthSelector, DonutChart, ProgressBar
    modals/                # TransactionForm, Breakdown, Filters, PeriodPicker,
                           # RecurringChargeForm
  contexts/                # AuthContext, PeriodContext, FiltersContext, ModalsContext,
                           # HolidaysContext (calendario CNBV)
  hooks/useData.tsx        # CRUD contra Supabase (categorías, métodos de pago,
                           # movimientos, desglose, presupuestos, compromisos)
  screens/                 # Login, Signup, Dashboard, Transactions, Detail,
                           # Commitments, Budgets, Settings + Categories/PaymentMethods
  utils/                   # supabase, format, location, paymentMethod, user,
                           # bankingDates (días hábiles/CNBV),
                           # creditCardRecommendation (días de financiamiento),
                           # installments (MSI), recurringCharges, paymentPeriods,
                           # *.test.ts (Vitest)
  constants/theme.ts       # paleta derivada de tamagui.config.ts
scripts/smoke.mjs          # prueba de humo con Chrome DevTools Protocol
wrangler.jsonc             # deploy Cloudflare + fallback SPA
supabase/
  migrations/              # fuente principal del esquema (MSI, recurrentes, RLS)
  config.toml              # configuración local de Supabase CLI
```

## Catálogo y clasificaciones de categorías

En **Ajustes → Categorías**, cada grupo muestra sus categorías y permite añadir
una desde su última fila. El botón **Editar** del grupo ajusta su nombre, color e icono.
Las clasificaciones se editan en la misma pantalla. En los
selectores, **Ocio · Suscripciones** ocupa una opción y el movimiento guarda una
sola categoría. Los gastos sin grupo tienen su propia apariencia y se muestran en
el grupo virtual **Otras**. Las categorías de ingresos aparecen directamente en su sección.

Cada clasificación tiene sus propios grupos y admite una asignación por categoría.
Por ejemplo, una suscripción puede quedar en **Deseos** en el presupuesto 50/30/20
y en **Fijos** en otra clasificación. En **Presupuestos** se puede consultar el
resumen de la clasificación elegida o el de los grupos visuales.

La [migración del catálogo](supabase/migrations/20261203090000_category_catalog.sql)
se aplica desde el repositorio web. Si dos nombres coinciden con la misma categoría,
conserva una referencia, reasigna movimientos y recurrentes, y suma presupuestos
del mismo mes. Elimina las categorías de gasto sin una equivalencia clara y sus
presupuestos. Los conceptos y recurrentes asociados conservan sus datos y quedan sin
categoría. Los ingresos existentes conservan sus categorías. Los hogares nuevos
reciben el catálogo automáticamente al crearse.

Aplica la migración de Supabase antes de publicar la web o la función de escaneo
actualizada. Los clientes móviles leen la etiqueta y el estilo efectivos desde la
misma base. La administración de grupos y clasificaciones está en la web.

## Cambios compartidos con la app móvil

Ejecuta `node scripts/check-shared.mjs` para comparar el motor financiero, sus pruebas, el cargador del historial, tipos, utilidades, filtros y tema base con `../cotrol-gastos`. Puedes indicar otra ruta al repositorio móvil como primer argumento. Si hay diferencias o faltan archivos, termina con código 1 sin sobrescribir nada.

El historial se carga por páginas de hasta 1,000 movimientos, ordenados por fecha de creación e identificador. Si una página falla, hay filas duplicadas o cambia el total, se ofrece reintentar. Solo se conserva la lectura anterior si se confirma la misma cuenta y el mismo hogar. Se sigue cargando todo el historial en memoria para calcular los totales.

La web reutiliza ficheros del proyecto Expo **como copias** (proyectos independientes, sin monorepo). Si tocas uno en el móvil, replícalo aquí:

| Fichero | Notas |
| --- | --- |
| `src/tamagui.config.ts` | Copia literal. Tokens base compartidos con Expo |
| `src/types/index.ts` | Copia literal (tipos del modelo de datos) |
| `src/utils/format.ts`, `src/utils/paymentMethod.ts`, `src/utils/user.ts` | Copia literal |
| `src/utils/{bankingDates,creditCardRecommendation,installments,recurringCharges,paymentPeriods,upcomingCardPayments,cardStatementAmounts,movementLedger,dashboardInsights,paymentSchedule,transactionDraft,transactionAuthor,operationAmounts,transactionBreakdown,loadHistory,duplicateDetection}.ts` y sus pruebas | Motor compartido: fechas, calendario, MSI, totales y autor real |
| `src/constants/theme.ts` | Copia literal (deriva de `tamagui.config.ts`) |
| `src/contexts/FiltersContext.tsx` | Copia literal |
| `src/components/DuplicateReview.tsx` | Comparación compartida con enlaces específicos de cada plataforma |
| `src/contexts/PeriodContext.tsx` | Copia literal. Ambas plataformas muestran una sola fecha en rangos de un día. |
| `src/contexts/AuthContext.tsx`, `src/hooks/useData.tsx` | Comparten la lógica de sesión y datos. El registro Web Push y el escaneo de tickets en `useData.tsx` son propios de la web. |
| `src/utils/supabase.ts` | **Reescrito**: navegador (localStorage) en lugar de AsyncStorage |
| `src/components/ui/{BorderedStack,Card,ProgressBar}.tsx` | Con variantes por plataforma, fuera de la comparación automática |
| `src/components/ui/Icon.tsx` | Nuevo en web: traduce nombres de Ionicons de la BD a `react-icons` |

Si agregas un icono nuevo en los ajustes del móvil, añádelo también a `ICON_MAP` en `src/components/ui/Icon.tsx`.

### Revisión de componentes compartidos de la v2.1

El selector de periodo usa la misma altura de 44, tipografía, radio y etiquetas de accesibilidad. La web añade teclado y un indicador de apertura. Expo conserva las áreas táctiles ampliadas y la navegación nativa. Los contenedores, tarjetas y barras de progreso conservan los tokens comunes. Los botones, iconos de categorías y controles de duplicados adaptan el teclado y el puntero web a la interacción táctil nativa. La gráfica circular usa SVG del navegador en web y `react-native-svg` en Expo. Estas variantes se revisan por separado de las copias literales.

## Despliegue

`npm run build` genera un sitio estático en `dist/` (Vite usa el modo `production`, por lo que
toma los valores de `.env.production` o, en su defecto, de las variables del host).

Al ser una SPA, el runtime debe servir `index.html` para cualquier ruta de navegación. Eso se
configura en `wrangler.jsonc`:

```jsonc
{
  "name": "bills",
  "compatibility_date": "2026-10-19",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application"
  }
}
```

> No uses `public/_redirects` con `/* /index.html 200`: el runtime nuevo de Cloudflare lo
> detecta como bucle infinito (error `100324`). El fallback de SPA va en `wrangler.jsonc`.

### Cloudflare Workers / Pages (static assets)

| Ajuste | Valor |
| --- | --- |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Output directory | `dist` |
| Node version | 22 (ver `.nvmrc`) |

Las variables **no se suben al repo**: defínelas en **Settings → Environment variables** del
proyecto, por separado para cada entorno:

- **Production:** `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (o
  `VITE_SUPABASE_PUBLISHABLE_KEY`) del proyecto Supabase de producción.
- **Preview:** los valores del proyecto de desarrollo (o de una rama/staging).

Vite expone las variables `VITE_*` que llegan por `process.env` durante el build, así que las
del panel de Cloudflare tienen prioridad sobre cualquier `.env.production` local. Si cambias
una variable, vuelve a desplegar para que se regenere el bundle.

> Alternativa: los valores de `.env.production` se pueden subir como *variables de entorno* de
> Cloudflare sin usar el archivo. Nunca uses `wrangler`/CI con credenciales en texto plano en
> el repositorio.

## Identificación de versiones y despliegues web

La versión funcional se define **solo en `package.json`**. Las etiquetas del título
y de Ajustes usan `AppVersion` y muestran `v1.0.0 · a83f912b`, por ejemplo. El
segundo valor identifica una compilación concreta y se genera automáticamente:

- En Cloudflare Workers Builds se utiliza `WORKERS_CI_BUILD_UUID` como identidad.
- En builds locales y otros proveedores se genera un UUID nuevo. Dos builds del
  mismo commit también tienen identidades distintas.
- El código de ocho caracteres visible se deriva de esa identidad completa.
  Es un identificador, no un contador incremental.
- Para una CI propia se puede definir `APP_BUILD_ID`. Si se fija manualmente,
  debe tener un valor distinto para cada entrega.

`npm run build` incluye los mismos metadatos en el JavaScript y en
`dist/version.json`: versión, identidad completa y corta, fecha UTC, entorno,
commit y estado del código respecto a Git. Los metadatos no incluyen credenciales ni otras
variables de entorno. El commit se obtiene de Workers Builds, Cloudflare Pages,
GitHub Actions o Git local; si Git no está disponible, el build sigue funcionando.
Los cambios sin confirmar se identifican como «con cambios locales» en Ajustes.

**La etiqueta describe el código que tiene cargado esa pestaña.** No se consulta
la versión del servidor para reemplazarla: una pestaña antigua conserva su ID
hasta que se recarga. Si se redespliega el mismo `dist`, conserva el ID porque es
la misma compilación. `/version.json` permite consultar los metadatos publicados.
En desarrollo la identidad corresponde al arranque de Vite, no a cada cambio por HMR.

En Ajustes se muestran también la fecha (en la zona horaria del navegador), el
entorno y el commit. Para subir la versión funcional sin crear un commit ni un
tag automáticamente:

```bash
npm version patch --no-git-tag-version   # 1.0.0 → 1.0.1
npm run build
```

El entorno visible es `development` en `npm run dev` y `production` en el build
normal. Para los despliegues de vista previa configura **`APP_ENV=preview`** en
las variables de compilación de Cloudflare (también admite `development` y
`production`). No se deduce el entorno por el nombre de una rama. `APP_ENV` solo cambia la
etiqueta visible; la conexión a Supabase sigue las variables `VITE_*` del entorno.

```bash
APP_ENV=preview npm run build
```

Este mecanismo solo aplica a la web; el móvil mantiene su configuración propia.

## Limitaciones conocidas

- El bundle ronda 1 MB (≈300 kB gzip); se puede dividir por rutas con `React.lazy` cuando haga falta.
- El aviso de consola `missing token color ... $color` viene de que el tema personalizado no define toda la paleta que Tamagui espera; es inofensivo y también aparece en el móvil.
