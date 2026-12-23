import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { Entry } from '@napi-rs/keyring'
import { createClient } from '@supabase/supabase-js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './tools'
import { readHousehold } from './data'

function client() {
  const mode = process.argv.includes('--production') ? 'production' : 'development'
  const env = parseEnv(readFileSync(new URL('../../.env.' + mode, import.meta.url), 'utf8'))
  const url = env.VITE_SUPABASE_URL!
  const key = env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!key || !url) throw Error()
  const entry = (name: string) => new Entry('control-gastos-mcp-' + mode + '-' + new URL(url).host, name)
  const db = createClient(url, key, {
    auth: {
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storage: {
        getItem: async (name) => entry(name).getPassword(),
        setItem: async (name, value) => entry(name).setPassword(value),
        removeItem: async (name) => {
          await entry(name).deleteCredential()
        },
      },
    },
  })
  return { db, mode, url }
}
async function main() {
  if (process.argv.includes('login')) {
    const { db, mode, url } = client()
    if (!process.stdin.isTTY) throw Error()
    const { input, password } = await import('@inquirer/prompts')
    console.error('Entorno de ' + mode + ' · ' + new URL(url).host)
    const email = await input({ message: 'Correo' })
    const secret = await password({ message: 'Contraseña' })
    const { error } = await db.auth.signInWithPassword({ email, password: secret })
    if (error) throw error
    console.error('Sesión guardada en el llavero.')
  } else if (process.argv.includes('logout')) {
    const { db } = client()
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) throw error
    console.error('Sesión del MCP cerrada.')
  } else {
    let connection: ReturnType<typeof client> | undefined
    await createServer((request) => readHousehold((connection ??= client()).db, request)).connect(
      new StdioServerTransport(),
    )
  }
}
main().catch(() => {
  console.error(
    'No se pudo iniciar el MCP o completar la autenticación. Verifica el entorno, el llavero y la sesión.',
  )
  process.exitCode = 1
})
