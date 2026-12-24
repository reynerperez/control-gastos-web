import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Configuración efímera para que otros proyectos no hereden el acceso al hogar.
const args = [fileURLToPath(new URL('./dist/index.mjs', import.meta.url))]
if (process.argv.includes('--production')) args.push('--production')
if (process.argv.includes('--proposals')) args.push('--proposals')
const result = spawnSync('codex', [
  '-c', 'mcp_servers.control_gastos.command=' + JSON.stringify(process.execPath),
  '-c', 'mcp_servers.control_gastos.args=' + JSON.stringify(args),
  ...(process.argv.includes('--check') ? ['mcp', 'get', 'control_gastos'] : []),
], { stdio: 'inherit', cwd: fileURLToPath(new URL('../', import.meta.url)) })
if (result.error) console.error('No se pudo abrir Codex. Verifica que su CLI esté disponible.')
process.exitCode = result.status ?? 1
