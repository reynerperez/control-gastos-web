# control-gastos-web — notas para agentes

La web (React + Vite + Tamagui) es el **único proyecto activo de Control de Gastos**.
En dispositivos móviles, la misma web adapta su interfaz al tamaño de pantalla y se usa
como aplicación web progresiva (PWA). En estas instrucciones, «móvil» se refiere a esa interfaz.

La antigua app de Expo (`../cotrol-gastos`) quedó descartada. Trabaja únicamente en este
repositorio e ignora las instrucciones antiguas del README sobre sincronizar archivos con Expo.

## Principios de producto

Ayudamos al hogar a organizarse, detectar patrones y ahorrar. Antes de añadir un campo o una pantalla, explica qué decisión facilita o qué trabajo evita.

- **Capturar lo mínimo indispensable.** Aprovecha primero los datos existentes. El uso diario debe funcionar aunque falten detalles.
- **Calcular automáticamente lo que se pueda.** Distingue las estimaciones de los datos confirmados y permite corregirlas sin repetir la captura.
- **Mostrar información que ayude a decidir.** Explica qué cambió, cuánto representa y qué movimientos lo sustentan. Omite conclusiones si falta evidencia.
- **Dejar el detalle como opción.** Mantén el flujo frecuente corto. Ofrece el desglose a quien lo necesite y evita exigir conciliaciones o cálculos bancarios.

## Antes de tocar código

1. **Sistema de diseño.** Los tokens y temas se mantienen en `src/tamagui.config.ts`.
   Para colores y espaciado usa los tokens (`$primary`, `$card`, `$text`, `$space.md`,
   `$radius.lg`, …) o `palette` de `src/constants/theme.ts`.
2. **Documentación de Tamagui v2:** consulta https://tamagui.dev/docs antes de introducir
   componentes nuevos. La app usa la versión **2.7.7**, no la 3.x.
3. **Capa de datos:** todo el CRUD vive en `src/hooks/useData.tsx` y se consume con `useData()`.
   No escribas consultas a Supabase dentro de componentes. Las migraciones del esquema
   y las políticas RLS se mantienen en `supabase/migrations/`.
4. **Fechas de pago:** usa `src/utils/bankingDates.ts` con el calendario de
   `HolidaysContext`. Cuando `payment_methods.due_day` tiene valor, usa el primer día fijo
   posterior al corte sin ajuste por inhábiles. En otro caso calcula la fecha con
   `grace_days` + `grace_days_type` (`natural`/`business`) y el calendario CNBV.
5. **Interfaz adaptable.** Al modificar la interfaz, comprueba que los flujos funcionen
   en escritorio y en la vista móvil, incluido el uso como PWA instalada.
6. **Idioma:** la interfaz, los comentarios y los mensajes de error van en español.

## Convenciones de UI web

- Componentes base: `src/components/ui/` (Card, Button, Field, Modal, Icon, CategoryIcon…).
  Prefiere reutilizarlos antes de crear nuevos.
- `Modal` es propio (overlay + Escape + bloqueo de scroll). Abre los modales desde
  `useModals()` (`components/modals/`).
- Espaciado: usa `gap` en `XStack`/`YStack` en lugar de márgenes sueltos. `SectionLabel`
  ya aplica uppercase.
- Accesibilidad: los elementos clicables que no son botones llevan `role` y `aria-label`
  (la prueba de humo los usa como selectores).
- Iconos: **nunca** uses nombres de Ionicons directamente en un componente web; pasa el nombre
  por `AppIcon` / `ICON_MAP` (`src/components/ui/Icon.tsx`).

## Verificación obligatoria

```bash
npm run typecheck      # tsc -b (incluye noUnusedLocals)
npm run build          # typecheck + build de producción
npm run dev &          # requerido por el smoke test
npm run smoke          # navegador real: login, pantallas, modales, layout móvil
```

`npm run smoke` arranca Chrome headless con un perfil temporal e inyecta una sesión simulada
(token falso) para poder renderizar las pantallas privadas: verifica render/layout/navegación,
**no** el flujo de datos real (esas peticiones fallan a propósito contra Supabase).

Config relevante en `vite.config.ts`: el plugin de Tamagui sobreescribe `envPrefix`, por eso
el config declara `envPrefix: ['VITE_']`. No lo quites o las variables de entorno dejan de
llegar al cliente.
