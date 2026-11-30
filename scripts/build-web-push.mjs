import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const result = await build({
  absWorkingDir: root,
  entryPoints: ['supabase/functions/web-push/index.ts'],
  outfile: 'supabase/functions/web-push/index.generated.js',
  tsconfig: 'tsconfig.app.json',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  external: ['npm:*', 'node:*'],
  metafile: true,
  write: false,
  plugins: [{
    name: 'sin-dependencias-de-interfaz',
    setup(context) {
      // Los motores de fechas importan utilidades que también exportan funciones visuales.
      // El bundle de servidor solo utiliza sus funciones de cálculo.
      context.onResolve({ filter: /^@\/constants\/theme$/ }, ({ path }) => ({
        path,
        external: true,
        sideEffects: false,
      }))
    },
  }],
})

if (Object.values(result.metafile.outputs).some((output) =>
  output.imports.some((entry) => entry.path.startsWith('@/'))
)) {
  throw new Error('El bundle de notificaciones incluyó dependencias de interfaz.')
}
await writeFile(result.outputFiles[0].path, result.outputFiles[0].contents)
