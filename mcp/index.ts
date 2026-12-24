import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { Entry } from '@napi-rs/keyring'
import { createClient } from '@supabase/supabase-js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './tools'
import { readHousehold } from './data'
import { accessProposal, dataFetch } from './proposals'

const mode = process.argv.includes('--production') ? 'production' : 'development'
const proposals = process.argv.includes('--proposals')

function config() {
  const env = parseEnv(readFileSync(new URL('../../.env.' + mode, import.meta.url), 'utf8'))
  const url = env.VITE_SUPABASE_URL!
  const key = env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!key || !url) throw Error()
  const entry = (name: string) => new Entry('control-gastos-mcp-' + mode + '-' + new URL(url).host, name)
  return { url, key, entry, access: entry('mcp-key') }
}

const auth = { detectSessionInUrl: false, autoRefreshToken: false, persistSession: false }

function client() {
  const { url, key, access } = config()
  const token = access.getPassword()
  if (!token) throw Error()
  return createClient(url, key, {
    global: { fetch: dataFetch(url, proposals), headers: { 'x-mcp-key': token } },
    auth,
  })
}

// Retirar la sesión ordinaria de versiones anteriores al migrar el llavero.
async function closeLegacySession({ url, key, entry }: ReturnType<typeof config>) {
  const legacy = entry('sb-' + new URL(url).hostname.split('.')[0] + '-auth-token')
  const previous = legacy.getPassword()
  if (!previous) return
  const db = createClient(url, key, { auth })
  const { error } = await db.auth.setSession(JSON.parse(previous))
  if (error && error.status !== 400 && error.status !== 403) throw error
  if (!error && (await db.auth.signOut({ scope: 'local' })).error) throw Error()
  legacy.deleteCredential()
}

async function main() {
  if (process.argv.includes('login')) {
    if (!process.stdin.isTTY) throw Error()
    const settings = config()
    const { url, key, access } = settings
    await closeLegacySession(settings)
    const db = createClient(url, key, { auth })
    const { input, password } = await import('@inquirer/prompts')
    console.error('Entorno de ' + mode + ' · ' + new URL(url).host)
    const email = await input({ message: 'Correo' })
    const secret = await password({ message: 'Contraseña' })
    const { error } = await db.auth.signInWithPassword({ email, password: secret })
    if (error) throw error
    try {
      const issued = await db.rpc('issue_mcp_key', { p_proposals: proposals })
      if (issued.error || !issued.data) throw Error()
      access.setPassword(issued.data)
    } finally {
      if ((await db.auth.signOut({ scope: 'local' })).error) throw Error()
    }
    console.error('Clave de 30 días guardada en el llavero · ' + (proposals ? 'lectura y propuestas' : 'solo lectura'))
  } else if (process.argv.includes('logout')) {
    const settings = config()
    await closeLegacySession(settings)
    const token = settings.access.getPassword()
    if (token) {
      const db = createClient(settings.url, settings.key, { auth, global: { headers: { 'x-mcp-key': token } } })
      const { error } = await db.rpc('revoke_mcp_key')
      if (error && error.code !== 'P0001') throw error
      settings.access.deleteCredential()
    }
    console.error('Sesión del MCP cerrada.')
  } else {
    let connection: ReturnType<typeof client> | undefined
    await createServer(
      (request) => readHousehold((connection ??= client()), request),
      mode,
      process.argv.includes('--compact'),
      proposals ? (request) => accessProposal((connection ??= client()), request) : undefined,
    ).connect(new StdioServerTransport())
  }
}
main().catch(() => {
  console.error(
    'No se pudo iniciar el MCP o completar la autenticación. Verifica el entorno, el llavero y la sesión.',
  )
  process.exitCode = 1
})
