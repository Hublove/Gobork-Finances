import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { secureHeaders } from 'hono/secure-headers'
import { isKind } from '../shared/accounts.ts'
import { isBank } from '../shared/banks.ts'
import type { ImportOptions } from '../shared/types.ts'
import type { Inbox } from './inbox.ts'
import { ParseError } from './parse.ts'
import { sampleStore } from './sample.ts'
import type { Store } from './store.ts'
import { Invalid, readAlertId, readCategory, readPlan, readRenewal, readReview, readRule, readSort, readTagName, readWidgets } from './validate.ts'

export function createApp(real: Store, inbox: Inbox | null = null) {
  const app = new Hono()
  let sample: Store | null = null

  app.use(compress())
  app.use(secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'self'"] },
  }))
  // The page always sends this header. Another website can't, so it can't read or change anything through your browser.
  app.use('/api/*', async (c, next) => {
    if (c.req.path !== '/api/health' && !c.req.header('x-finances')) return c.json({ error: 'Open the app to use this.' }, 403)
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('/api/*', bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.json({ error: 'That file is over 5 MB. Export a shorter period.' }, 413) }))
  app.onError((e, c) => {
    if (e instanceof ParseError || e instanceof Invalid) return c.json({ error: e.message }, 400)
    if (e instanceof SyntaxError) return c.json({ error: 'That request could not be read.' }, 400)
    console.error(e)
    return c.json({ error: 'Something went wrong on the server. Its log has the details.' }, 500)
  })

  // Sample data lives in memory, in its own store, so it never mixes with the real thing.
  const store = (h: string | undefined) => (h === 'sample' ? (sample ??= sampleStore()) : real)
  const importOptions = async (json: Promise<unknown>): Promise<ImportOptions> => {
    const b = (await json) as Partial<ImportOptions> | null
    if (typeof b?.text !== 'string' || typeof b.filename !== 'string') throw new Invalid('No file was sent')
    if (b.bank && !isBank(b.bank)) throw new Invalid('Bank is not valid')
    if (b.kind && !isKind(b.kind)) throw new Invalid('Account type is not valid')
    if (b.dateOrder && !['mdy', 'dmy'].includes(b.dateOrder)) throw new Invalid('Date order is not valid')
    return {
      text: b.text, filename: b.filename.slice(0, 200), bank: b.bank, kind: b.kind, dateOrder: b.dateOrder,
      flip: typeof b.flip === 'boolean' ? b.flip : undefined,
      accountId: typeof b.accountId === 'number' ? b.accountId : undefined,
      accountName: typeof b.accountName === 'string' ? b.accountName.slice(0, 60) : undefined,
    }
  }

  app.get('/api/health', (c) => c.json({ ok: true }))
  app.get('/api/snapshot', (c) => {
    if (c.req.header('x-finances') === 'sample' && c.req.query('fresh')) sample = null
    const sampling = c.req.header('x-finances') === 'sample'
    return c.json({ ...store(c.req.header('x-finances')).snapshot(), inbox: sampling ? null : (inbox?.state() ?? null) })
  })
  app.post('/api/import/preview', async (c) => c.json(store(c.req.header('x-finances')).preview(await importOptions(c.req.json()))))
  app.post('/api/import', async (c) => c.json(store(c.req.header('x-finances')).import(await importOptions(c.req.json()))))
  app.get('/api/inbox/:id', (c) => {
    const file = inbox?.read(c.req.param('id'))
    return file ? c.json(file) : c.json({ error: 'That file is no longer waiting. Reload the page.' }, 404)
  })
  app.post('/api/inbox/:id/done', async (c) => {
    const { added } = ((await c.req.json()) ?? {}) as { added?: unknown }
    return inbox?.settle(c.req.param('id'), typeof added === 'number' ? added : null) ? c.json({ ok: true }) : c.json({ error: 'That file is no longer waiting. Reload the page.' }, 404)
  })
  app.post('/api/inbox-news', async (c) => {
    const { remove } = ((await c.req.json()) ?? {}) as { remove?: unknown }
    if (c.req.header('x-finances') !== 'sample') real.inboxSeenNews(remove === true)
    return c.json({ ok: true })
  })
  app.delete('/api/imports/:id', (c) => { store(c.req.header('x-finances')).deleteImport(Number(c.req.param('id'))); return c.json({ ok: true }) })
  app.patch('/api/transactions/:id', async (c) => {
    const s = store(c.req.header('x-finances'))
    const id = Number(c.req.param('id'))
    const b = (await c.req.json()) as { category?: unknown; tag?: unknown; on?: unknown; unlock?: unknown } | null
    if (!s.db.prepare('SELECT 1 FROM transactions WHERE id = ?').get(id)) return c.json({ error: 'That transaction is gone. Reload the page.' }, 404)
    if (b?.unlock === true) return c.json({ change: s.unlock(id) })
    if (typeof b?.category === 'string' && s.hasCategory(b.category)) return c.json({ change: s.setCategory([id], b.category) })
    if (typeof b?.tag === 'number' && s.hasTag(b.tag)) return c.json({ change: s.setTag(id, b.tag, b.on === true) })
    throw new Invalid('That category or tag no longer exists')
  })
  app.post('/api/sort', async (c) => {
    const s = store(c.req.header('x-finances'))
    const { ids, category } = readSort(await c.req.json())
    if (!s.hasCategory(category)) throw new Invalid('That category or tag no longer exists')
    const there = ids.filter((id) => s.db.prepare('SELECT 1 FROM transactions WHERE id = ?').get(id))
    if (!there.length) return c.json({ error: 'Those purchases are gone. Reload the page.' }, 404)
    return c.json({ change: s.setCategory(there, category) })
  })
  app.put('/api/categories/:id', async (c) => { store(c.req.header('x-finances')).saveCategory(readCategory(c.req.param('id'), await c.req.json())); return c.json({ ok: true }) })
  app.delete('/api/categories/:id', (c) => {
    if (!store(c.req.header('x-finances')).deleteCategory(c.req.param('id'))) throw new Invalid('This category is built in and has to stay')
    return c.json({ ok: true })
  })
  app.post('/api/tags', async (c) => c.json(store(c.req.header('x-finances')).addTag(readTagName(await c.req.json()))))
  app.delete('/api/tags/:id', (c) => { store(c.req.header('x-finances')).deleteTag(Number(c.req.param('id'))); return c.json({ ok: true }) })
  const saveRule = (s: Store, id: number, body: unknown) => {
    const rule = readRule(id, body)
    if ((rule.category && !s.hasCategory(rule.category)) || !rule.tags.every(s.hasTag)) throw new Invalid('That category or tag no longer exists')
    return s.saveRule(rule)
  }
  app.post('/api/rules', async (c) => c.json(saveRule(store(c.req.header('x-finances')), 0, await c.req.json())))
  app.put('/api/rules/:id', async (c) => c.json(saveRule(store(c.req.header('x-finances')), Number(c.req.param('id')), await c.req.json())))
  app.delete('/api/rules/:id', (c) => c.json(store(c.req.header('x-finances')).deleteRule(Number(c.req.param('id')))))
  app.put('/api/renewals', async (c) => {
    const s = store(c.req.header('x-finances'))
    const mark = readRenewal(await c.req.json())
    if (mark.status === null) s.clearRenewal(mark.key)
    else s.markRenewal(mark)
    return c.json({ ok: true })
  })
  app.post('/api/alerts/dismiss', async (c) => { store(c.req.header('x-finances')).dismissAlert(readAlertId(await c.req.json())); return c.json({ ok: true }) })
  app.post('/api/alerts/restore', async (c) => { store(c.req.header('x-finances')).restoreAlert(readAlertId(await c.req.json())); return c.json({ ok: true }) })
  app.post('/api/review', async (c) => {
    const { ids, decision } = readReview(await c.req.json())
    const s = store(c.req.header('x-finances'))
    const count = s.review(ids, decision)
    return c.json({ count, change: count ? s.lastChange() : null })
  })
  app.post('/api/undo/:id', (c) => c.json({ message: store(c.req.header('x-finances')).undo(Number(c.req.param('id'))) }))
  app.put('/api/plan', async (c) => { store(c.req.header('x-finances')).savePlan(readPlan(await c.req.json())); return c.json({ ok: true }) })
  app.put('/api/widgets', async (c) => { store(c.req.header('x-finances')).saveWidgets(readWidgets(await c.req.json())); return c.json({ ok: true }) })
  app.get('/api/backup', (c) => c.body(new Uint8Array(store(c.req.header('x-finances')).backup()), 200, { 'Content-Type': 'application/vnd.sqlite3' }))
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
  return app
}
