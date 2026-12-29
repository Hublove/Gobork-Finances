import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createApp } from './app.ts'
import { Store } from './store.ts'

const dir = process.env.DATA_DIR ?? './data'
mkdirSync(dir, { recursive: true })
const store = new Store(join(dir, 'finances.db'))
const app = createApp(store)
app.use('*', serveStatic({ root: './dist/web' }))

const port = Number(process.env.PORT ?? 3000)
// Private by default. The container sets HOST, and compose only publishes it on the server's own loopback address.
const hostname = process.env.HOST ?? '127.0.0.1'
const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`Finances is running on http://${hostname}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { server.close(); store.db.close(); process.exit(0) })
}
