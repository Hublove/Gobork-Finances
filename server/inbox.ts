import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ImportOptions, InboxState } from '../shared/types.ts'
import { ParseError } from './parse.ts'
import type { Store } from './store.ts'

const MAX_BYTES = 5 * 1024 * 1024

/**
 * Imports bank files saved to one folder. It only ever reads the folder: files are remembered by their contents,
 * so they can stay, be renamed or be deleted. Anything the import screen would have asked about waits for a person.
 */
export class Inbox {
  private files = new Map<string, { sig: string; since: number; id: string | null }>()
  private waiting = new Map<string, { path: string; filename: string; reason: string; canReview: boolean }>()
  private problem: string | null = null
  private store: Store
  private dir: string
  private settleMs: number

  constructor(store: Store, dir: string, settleMs = 10_000) {
    this.store = store
    this.dir = dir
    this.settleMs = settleMs
  }

  state = (): InboxState => ({
    problem: this.problem,
    waiting: [...this.waiting].map(([id, { filename, reason, canReview }]) => ({ id, filename, reason, canReview })),
    last: this.store.inboxLast(),
    news: this.store.inboxNews(),
  })

  scan(now = Date.now()) {
    let names: string[]
    try {
      names = readdirSync(this.dir, { withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.') && /\.csv$/i.test(f.name)).map((f) => f.name).sort()
      this.problem = null
    } catch (e) {
      if (!this.problem) console.error('The bank file folder could not be opened.', e)
      this.problem = "The app can't open your bank file folder."
      this.waiting.clear()
      return
    }
    const waiting: typeof this.waiting = new Map()
    for (const old of this.files.keys()) if (!names.includes(old)) this.files.delete(old)
    for (const filename of names) {
      const path = join(this.dir, filename)
      try {
        const { size, mtimeMs } = statSync(path)
        const sig = `${size}:${mtimeMs}`
        let file = this.files.get(filename)
        if (file?.sig !== sig) this.files.set(filename, (file = { sig, since: now, id: null }))
        // A file still being copied over keeps changing, so wait until it has been still for a while.
        if (now - file.since < this.settleMs) continue
        if (file.id && this.store.inboxSeen(file.id)) continue
        if (size > MAX_BYTES) { waiting.set(`big:${filename}`, { path, filename, reason: "It's over 5 MB. Export a shorter period.", canReview: false }); continue }
        const text = readFileSync(path, 'utf8')
        const id = (file.id = createHash('sha256').update(text).digest('hex').slice(0, 32))
        if (this.store.inboxSeen(id)) continue
        const reason = this.tryImport(id, { text, filename })
        if (reason) waiting.set(id, { path, filename, reason, canReview: true })
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code === 'ENOENT') continue
        if (e instanceof ParseError) waiting.set(this.files.get(filename)?.id ?? `bad:${filename}`, { path, filename, reason: e.message, canReview: true })
        else {
          if (![...this.waiting.values()].some((w) => w.filename === filename)) console.error(`Could not import ${filename}.`, e)
          waiting.set(`bad:${filename}`, { path, filename, reason: code === 'EACCES' ? "The app isn't allowed to read this file." : 'Something went wrong reading it. The server log has the details.', canReview: false })
        }
      }
    }
    this.waiting = waiting
  }

  /** Imports the file when nothing about it is in doubt. Otherwise says what is. */
  private tryImport(id: string, o: ImportOptions): string | null {
    let options = o
    let p = this.store.preview(options)
    const order = p.dateOrder && p.accountId !== null ? this.store.knownDateOrder(p.accountId) : null
    if (p.warnings.length && order) p = this.store.preview((options = { ...o, dateOrder: order }))
    if (p.accountId === null) return 'First file from this account, so check it once. After that they import by themselves.'
    if (this.store.hasTwin(p.accountId, p.kindSure)) return 'You have more than one account like this, and the file does not say which it is for.'
    if (p.warnings.length) return p.warnings[0]!
    if (p.skipped.some((s) => /couldn't be read/.test(s.reason))) return 'Some lines could not be read.'
    // Overlapping dates with nothing in common usually means a second account at the same bank.
    if (p.duplicates === 0 && this.store.hasBetween(p.accountId, p.from, p.to)) return `Nothing in it matches what ${p.accountName} already has for those dates. Is it the same account?`
    const { added, importId } = this.store.import(options)
    this.store.inboxDone(id, { filename: o.filename, at: new Date().toISOString(), added, news: importId })
    return null
  }

  read(id: string): { text: string; filename: string } | null {
    const w = this.waiting.get(id)
    if (!w?.canReview) return null
    try {
      return { filename: w.filename, text: readFileSync(w.path, 'utf8') }
    } catch { return null }
  }
  /** A person has added or skipped it on the import screen. */
  settle(id: string, added: number | null): boolean {
    const w = this.waiting.get(id)
    if (!w?.canReview) return false
    this.store.inboxDone(id, { filename: w.filename, at: new Date().toISOString(), added })
    this.waiting.delete(id)
    return true
  }
}
