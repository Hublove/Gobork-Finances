import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createApp } from './app.ts'
import { Inbox } from './inbox.ts'
import { Store } from './store.ts'

const dir = process.env.DATA_DIR ?? './data'
mkdirSync(dir, { recursive: true })
const store = new Store(join(dir, 'finances.db'))
// The folder bank files are saved to. The container sets it. Without it, files only come in through the import screen.
const inbox = process.env.INBOX_DIR ? new Inbox(store, process.env.INBOX_DIR) : null
const app = createApp(store, inbox)
const scan = () => { try { inbox?.scan() } catch (e) { console.error(e) } }
scan()
const timer = inbox && setInterval(scan, 15_000)
// Built files have their contents in their name, so a browser can keep them for good.
app.use('/assets/*', serveStatic({ root: './dist/web', onFound: (_, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }))
app.use('*', serveStatic({ root: './dist/web', onFound: (_, c) => c.header('Cache-Control', 'no-cache') }))

const port = Number(process.env.PORT ?? 3000)
// Private by default. The container sets HOST, and compose only publishes it on the server's own loopback address.
const hostname = process.env.HOST ?? '127.0.0.1'
const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`Finances is running on http://${hostname}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { if (timer) clearInterval(timer); server.close(); store.db.close(); process.exit(0) })
}
