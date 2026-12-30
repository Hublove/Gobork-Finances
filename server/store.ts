import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'
import { starterWidgets, fitWidget } from '../shared/starter.ts'
import { applyRules } from '../shared/rules.ts'
import { toAccount, type Account, type AccountData } from '../shared/accounts.ts'
import { EMPTY_PLAN, FIXED_CATEGORIES, STARTER_CATEGORIES, type Category, type Change, type DateOrder, type Decision, type ImportOptions, type ImportPreview, type ImportRecord, type InboxDone, type Plan, type RenewalMark, type Rule, type RuleResult, type Snapshot, type Source, type Suggestion, type Tag, type Txn, type TxnTag, type Widget } from '../shared/types.ts'
import { findTransferPairs, guessCategory, merchantName } from './categorize.ts'
import { parseBankCsv, type ParsedFile } from './parse.ts'
import { Invalid } from './validate.ts'

const MIGRATIONS = [
  `CREATE TABLE accounts (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, bank TEXT NOT NULL, kind TEXT NOT NULL, flip INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE imports (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), filename TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, color INTEGER, budget_cents INTEGER, budget_period TEXT NOT NULL DEFAULT 'week', position INTEGER NOT NULL);
   CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
   CREATE TABLE rules (id INTEGER PRIMARY KEY AUTOINCREMENT, enabled INTEGER NOT NULL, text TEXT NOT NULL, account_id INTEGER REFERENCES accounts(id),
     direction TEXT NOT NULL, min_cents INTEGER, max_cents INTEGER, category TEXT REFERENCES categories(id) ON DELETE SET NULL);
   CREATE TABLE rule_tags (rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (rule_id, tag_id));
   CREATE TABLE transactions (
     id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
     date TEXT NOT NULL, description TEXT NOT NULL, merchant TEXT NOT NULL, amount_cents INTEGER NOT NULL,
     category TEXT NOT NULL REFERENCES categories(id), category_source TEXT NOT NULL, category_rule_id INTEGER,
     fingerprint TEXT NOT NULL, UNIQUE (account_id, fingerprint));
   CREATE INDEX transactions_date ON transactions(date);
   -- removed = 1 remembers that a person took a tag off, so nothing automatic puts it back.
   CREATE TABLE transaction_tags (transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
     source TEXT NOT NULL, rule_id INTEGER, removed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (transaction_id, tag_id));
   -- Suggestions a person has already said no to, such as 'category:fun' or 'tag:3'.
   CREATE TABLE reviewed (transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, item TEXT NOT NULL, PRIMARY KEY (transaction_id, item));
   CREATE TABLE changes (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL, data TEXT NOT NULL);
   CREATE TABLE renewals (key TEXT PRIMARY KEY, status TEXT NOT NULL, cadence TEXT, at TEXT NOT NULL);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // 'chequing' became 'debit'. Typed balances and date orders are saved under the account's key, so they move with it.
  `UPDATE accounts SET kind = 'debit', key = replace(key, ':chequing', ':debit') WHERE kind = 'chequing';
   UPDATE settings SET value = replace(replace(replace(value, '"amex:chequing', '"amex:debit'), '"cibc:chequing', '"cibc:debit'), '"wealthsimple:chequing', '"wealthsimple:debit')
     WHERE key IN ('plan', 'dateOrders');`,
]

/** Everything rules or a person can change about one transaction, so it can be put back exactly. */
interface TxnState {
  category: string
  source: Source
  ruleId: number | null
  tags: { tag: number; source: string; rule: number | null; removed: number }[]
  reviewed: string[]
}
const suggestionItems = (s: Suggestion) => [...(s.category ? [`category:${s.category.id}`] : []), ...s.add.map((t) => `tag:${t.id}`), ...s.drop.map((id) => `untag:${id}`)]

type Row = ParsedFile['rows'][number]
/**
 * Two identical coffees on one day are both real, so the count within the file is part of the fingerprint.
 * Importing an overlapping export gives the same fingerprints again, and those rows are ignored.
 */
export function fingerprints(rows: Row[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const base = `${r.date}|${r.description.toLowerCase()}|${r.amountCents}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return createHash('sha256').update(`${base}|${n}`).digest('hex').slice(0, 32)
  })
}

export class Store {
  readonly db: Database.Database

  constructor(path: string) {
    this.db = new Database(path)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    const version = this.db.pragma('user_version', { simple: true }) as number
    if (version > MIGRATIONS.length) throw new Error('This database was made by a newer version of the app.')
    MIGRATIONS.slice(version).forEach((sql, i) => this.db.transaction(() => { this.db.exec(sql); this.db.pragma(`user_version = ${version + i + 1}`) })())
    if (version === 0) STARTER_CATEGORIES.forEach((c, i) => this.db.prepare('INSERT INTO categories (id, name, color, position) VALUES (?, ?, ?, ?)').run(c.id, c.name, c.color, i))
  }

  private setting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row ? (JSON.parse(row.value) as T) : fallback
  }
  private saveSetting(key: string, value: unknown) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
  }
  plan = (): Plan => {
    const saved = this.setting<Partial<Plan>>('plan', {})
    return { ...EMPTY_PLAN, ...saved, loan: { ...EMPTY_PLAN.loan, ...saved.loan }, worth: { ...EMPTY_PLAN.worth, ...saved.worth } }
  }
  savePlan = (plan: Plan) => this.saveSetting('plan', plan)
  // Layouts saved before components had a smallest size grow to it here.
  widgets = (): Widget[] => this.setting('widgets', starterWidgets()).map(fitWidget)
  saveWidgets = (widgets: Widget[]) => this.saveSetting('widgets', widgets.map(fitWidget))

  accounts(): Account[] {
    const rows = this.db.prepare(`SELECT a.id, a.key, a.name, a.bank, a.kind, a.flip,
      (SELECT MAX(created_at) FROM imports WHERE account_id = a.id) AS lastImportAt,
      (SELECT MAX(date) FROM transactions WHERE account_id = a.id) AS latestTxn FROM accounts a ORDER BY a.id`).all() as (Omit<AccountData, 'flip'> & { flip: number })[]
    return rows.map((r) => toAccount({ ...r, flip: !!r.flip }))
  }
  transactions(): Txn[] {
    const tags = new Map<number, TxnTag[]>()
    for (const t of this.db.prepare('SELECT transaction_id AS txn, tag_id AS id, source, rule_id AS ruleId FROM transaction_tags WHERE removed = 0 ORDER BY tag_id').all() as (TxnTag & { txn: number })[]) {
      const { txn, ...tag } = t
      tags.set(txn, [...(tags.get(txn) ?? []), tag])
    }
    const rows = this.db.prepare(`SELECT id, account_id AS accountId, import_id AS importId, date, description, merchant, amount_cents AS amountCents,
      category, category_source AS categorySource, category_rule_id AS categoryRuleId FROM transactions ORDER BY date DESC, id DESC`).all() as Omit<Txn, 'tags' | 'locked'>[]
    const tagged = new Set((this.db.prepare("SELECT DISTINCT transaction_id AS id FROM transaction_tags WHERE source = 'hand'").all() as { id: number }[]).map((r) => r.id))
    return rows.map((r) => ({ ...r, tags: tags.get(r.id) ?? [], locked: r.categorySource === 'hand' || tagged.has(r.id) }))
  }
  categories = () => this.db.prepare('SELECT id, name, color, budget_cents AS budgetCents, budget_period AS budgetPeriod FROM categories ORDER BY position').all() as Category[]
  tags = () => this.db.prepare('SELECT id, name FROM tags ORDER BY name COLLATE NOCASE').all() as Tag[]
  rules(): Rule[] {
    const links = this.db.prepare('SELECT rule_id AS rule, tag_id AS tag FROM rule_tags ORDER BY tag_id').all() as { rule: number; tag: number }[]
    const rows = this.db.prepare(`SELECT id, enabled, text, account_id AS accountId, direction, min_cents AS minCents, max_cents AS maxCents, category FROM rules ORDER BY id`).all() as (Omit<Rule, 'tags' | 'enabled'> & { enabled: number })[]
    return rows.map((r) => ({ ...r, enabled: !!r.enabled, tags: links.filter((l) => l.rule === r.id).map((l) => l.tag) }))
  }
  imports = () => this.db.prepare(`SELECT i.id, i.account_id AS accountId, i.filename, i.created_at AS createdAt,
      (SELECT COUNT(*) FROM transactions WHERE import_id = i.id) AS rows FROM imports i ORDER BY i.id DESC`).all() as ImportRecord[]
  snapshot = (): Omit<Snapshot, 'inbox'> => ({ accounts: this.accounts(), categories: this.categories(), tags: this.tags(), rules: this.rules(), suggestions: this.suggestions(), lastChange: this.lastChange(), renewals: this.renewals(), dismissedAlerts: this.dismissedAlerts(), transactions: this.transactions(), imports: this.imports(), plan: this.plan(), widgets: this.widgets() })

  /**
   * Brings every transaction in line with the saved rules, the built-in guesses and transfer matching.
   * Transactions a person has touched are never changed here. Everything else follows entirely from the rules,
   * which is why putting a rule back and running this again is a complete undo. Returns how many changed.
   */
  private reapply(): number {
    const rules = this.rules()
    const accounts = new Map(this.accounts().map((a) => [a.id, a]))
    const known = new Set(this.categories().map((c) => c.id))
    const open = this.transactions().filter((t) => !t.locked).map((t) => ({ t, account: accounts.get(t.accountId)!, byRule: applyRules(rules, t) }))
    const pairs = findTransferPairs(open.filter((o) => !o.byRule.category).map((o) => ({ ...o.t, account: o.account })))
    const setCategory = this.db.prepare('UPDATE transactions SET category = ?, category_source = ?, category_rule_id = ? WHERE id = ?')
    const clearTags = this.db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?')
    let changed = 0
    for (const { t, account, byRule } of open) {
      const [category, source, ruleId]: [string, Source, number | null] = byRule.category ? [byRule.category.id, 'rule', byRule.category.ruleId]
        : pairs.has(t.id) ? ['transfer', 'pair', null] : [guessCategory({ ...t, account }), 'guess', null]
      const next = known.has(category) ? category : 'other'
      const sameTags = t.tags.length === byRule.tags.length && byRule.tags.every((x) => t.tags.some((y) => y.id === x.id))
      const sameSources = byRule.tags.every((x) => t.tags.some((y) => y.id === x.id && y.ruleId === x.ruleId))
      if (next !== t.category || source !== t.categorySource || ruleId !== t.categoryRuleId) setCategory.run(next, source, ruleId, t.id)
      if (!sameTags || !sameSources) {
        clearTags.run(t.id)
        for (const x of byRule.tags) this.putRuleTag(t.id, x)
      }
      if (next !== t.category || !sameTags) changed++
    }
    return changed
  }
  private putRuleTag(txn: number, tag: { id: number; ruleId: number }) {
    this.db.prepare(`INSERT INTO transaction_tags (transaction_id, tag_id, source, rule_id) VALUES (?, ?, 'rule', ?)
      ON CONFLICT (transaction_id, tag_id) DO UPDATE SET source = 'rule', rule_id = excluded.rule_id, removed = 0`).run(txn, tag.id, tag.ruleId)
  }

  /** The "Check these" pile: where the rules disagree with something set by hand, minus what was already answered. */
  suggestions(): Suggestion[] {
    const rules = this.rules()
    const seen = new Set((this.db.prepare("SELECT transaction_id || ' ' || item AS k FROM reviewed").all() as { k: string }[]).map((r) => r.k))
    return this.transactions().filter((t) => t.locked).flatMap((t) => {
      const want = applyRules(rules, t)
      const has = new Set(t.tags.map((x) => x.id))
      const s: Suggestion = {
        txnId: t.id,
        category: want.category && want.category.id !== t.category && !seen.has(`${t.id} category:${want.category.id}`) ? want.category : null,
        add: want.tags.filter((x) => !has.has(x.id) && !seen.has(`${t.id} tag:${x.id}`)),
        drop: t.tags.filter((x) => x.source === 'rule' && !want.tags.some((w) => w.id === x.id) && !seen.has(`${t.id} untag:${x.id}`)).map((x) => x.id),
      }
      return suggestionItems(s).length ? [s] : []
    })
  }
  private dismiss(s: Suggestion) {
    for (const item of suggestionItems(s)) this.db.prepare('INSERT OR IGNORE INTO reviewed (transaction_id, item) VALUES (?, ?)').run(s.txnId, item)
  }

  private state(id: number): TxnState | null {
    const row = this.db.prepare('SELECT category, category_source AS source, category_rule_id AS ruleId FROM transactions WHERE id = ?').get(id) as Pick<TxnState, 'category' | 'source' | 'ruleId'> | undefined
    if (!row) return null
    return {
      ...row,
      tags: this.db.prepare('SELECT tag_id AS tag, source, rule_id AS rule, removed FROM transaction_tags WHERE transaction_id = ? ORDER BY tag_id').all(id) as TxnState['tags'],
      reviewed: (this.db.prepare('SELECT item FROM reviewed WHERE transaction_id = ? ORDER BY item').all(id) as { item: string }[]).map((r) => r.item),
    }
  }

  /** Runs an edit on some transactions and records it, so it can be put back. */
  private recordEdit(ids: number[], summary: string, edit: () => void): Change {
    return this.db.transaction(() => {
      const before = new Map(ids.map((id) => [id, this.state(id)!]))
      edit()
      return this.record('review', summary, ids.map((id) => ({ id, before: before.get(id)!, after: this.state(id)! })))
    })()
  }
  private nameOf = (ids: number[]) => (ids.length === 1 ? (this.db.prepare('SELECT merchant FROM transactions WHERE id = ?').pluck().get(ids[0]) as string) : `${ids.length} purchases`)

  /** Answers items in the pile. "new" follows the rule, "both" keeps what is there and adds the rule's tags. */
  review(ids: number[], decision: Decision): number {
    return this.db.transaction(() => {
      const wanted = new Set(ids)
      const items = this.suggestions().filter((s) => wanted.has(s.txnId))
      const entries = items.map((s) => {
        const before = this.state(s.txnId)!
        if (decision === 'mine') this.dismiss(s)
        else if (decision === 'both') {
          for (const t of s.add) this.putRuleTag(s.txnId, t)
          this.dismiss({ ...s, add: [] })
        } else {
          if (s.category) this.db.prepare("UPDATE transactions SET category = ?, category_source = 'rule', category_rule_id = ? WHERE id = ?").run(s.category.id, s.category.ruleId, s.txnId)
          if (s.add.length) {
            // Taking the rule's tags means they replace mine.
            const txn = this.transactions().find((t) => t.id === s.txnId)!
            this.db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(s.txnId)
            for (const t of applyRules(this.rules(), txn).tags) this.putRuleTag(s.txnId, t)
          } else for (const tag of s.drop) this.db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ? AND tag_id = ?').run(s.txnId, tag)
        }
        return { id: s.txnId, before, after: this.state(s.txnId)! }
      })
      if (entries.length) this.record('review', `${decision === 'mine' ? 'Kept yours' : decision === 'new' ? 'Used the new version' : 'Kept both'} on ${entries.length} ${entries.length === 1 ? 'purchase' : 'purchases'}`, entries)
      return entries.length
    })()
  }

  private record(kind: 'rule' | 'review', summary: string, data: unknown): Change {
    this.db.prepare('INSERT INTO changes (created_at, kind, summary, data) VALUES (?, ?, ?, ?)').run(new Date().toISOString(), kind, summary, JSON.stringify(data))
    return this.lastChange()!
  }
  lastChange = () => (this.db.prepare('SELECT id, summary, created_at AS at FROM changes ORDER BY id DESC LIMIT 1').get() ?? null) as Snapshot['lastChange']

  /** Undoes the latest change. Anything a person has edited since stays as they left it. */
  undo(id: number): string {
    return this.db.transaction(() => {
      const last = this.db.prepare('SELECT id, kind, data FROM changes ORDER BY id DESC LIMIT 1').get() as { id: number; kind: string; data: string } | undefined
      if (!last || last.id !== id) throw new Invalid('Something newer has changed since. Reload to see the latest change.')
      this.db.prepare('DELETE FROM changes WHERE id = ?').run(id)
      if (last.kind === 'rule') {
        const { before, after } = JSON.parse(last.data) as { before: Rule | null; after: Rule | null }
        // A brand new rule is switched off, not thrown away, so nobody has to type it again.
        const rule = before ?? { ...after!, enabled: false }
        this.writeRule({
          ...rule,
          category: rule.category && this.hasCategory(rule.category) ? rule.category : null,
          tags: rule.tags.filter(this.hasTag),
          accountId: rule.accountId !== null && this.accounts().some((a) => a.id === rule.accountId) ? rule.accountId : null,
        })
        this.reapply()
        return before ? 'Undone. The rule is back to how it was.' : 'Undone. The rule is saved but switched off.'
      }
      let kept = 0
      for (const e of JSON.parse(last.data) as { id: number; before: TxnState; after: TxnState }[]) {
        const now = this.state(e.id)
        if (!now) continue
        if (JSON.stringify(now) !== JSON.stringify(e.after)) { kept++; continue }
        this.db.prepare('UPDATE transactions SET category = ?, category_source = ?, category_rule_id = ? WHERE id = ?').run(this.known(e.before.category), e.before.source, e.before.ruleId, e.id)
        this.db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(e.id)
        this.db.prepare('DELETE FROM reviewed WHERE transaction_id = ?').run(e.id)
        for (const t of e.before.tags.filter((x) => this.hasTag(x.tag))) this.db.prepare('INSERT INTO transaction_tags (transaction_id, tag_id, source, rule_id, removed) VALUES (?, ?, ?, ?, ?)').run(e.id, t.tag, t.source, t.rule, t.removed)
        for (const item of e.before.reviewed) this.db.prepare('INSERT INTO reviewed (transaction_id, item) VALUES (?, ?)').run(e.id, item)
      }
      this.reapply()
      return kept ? `Undone, except ${kept} you or a rule changed since.` : 'Undone.'
    })()
  }

  /** A built-in category may have been deleted by its owner. */
  private known = (id: string) => (this.db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id) ? id : 'other')

  private read(o: ImportOptions) {
    const base = { filename: o.filename, bank: o.bank, kind: o.kind, dateOrder: o.dateOrder }
    const accounts = this.accounts()
    let account = o.accountId ? accounts.find((a) => a.id === o.accountId) : undefined
    let parsed: ParsedFile | null = null
    if (!account) {
      parsed = parseBankCsv(o.text, base)
      const { key, bank, number } = parsed.account
      if (o.accountId !== 0) account = accounts.find((a) => a.key === key)
      // A card number settles it, even if someone has corrected what type of account it is.
      if (o.accountId !== 0 && !account && !o.kind && number) account = accounts.find((a) => a.bank === bank && a.number === number)
    }
    // A saved account knows its own bank and type better than a guess from the file.
    const known = account ? { ...base, bank: account.bank, kind: account.kind } : base
    const flip = o.flip ?? account?.flip ?? false
    const same = parsed && !flip && (!account || account.kind === parsed.account.kind)
    const kindSure = parsed?.kindSure ?? true
    return { parsed: same ? parsed! : parseBankCsv(o.text, { ...known, flip }), account, flip, kindSure }
  }

  preview(o: ImportOptions): ImportPreview {
    const { parsed, account, flip, kindSure } = this.read(o)
    const shown = account ?? parsed.account
    const prints = fingerprints(parsed.rows)
    const inAccount = this.db.prepare('SELECT 1 FROM transactions WHERE account_id = ? AND fingerprint = ?')
    const elsewhere = this.db.prepare('SELECT 1 FROM transactions WHERE account_id <> ? AND fingerprint = ?')
    const dupes = prints.map((p) => !!account && !!inAccount.get(account.id, p))
    const duplicates = dupes.filter(Boolean).length
    const warnings = [...parsed.warnings]
    const other = prints.filter((p) => elsewhere.get(account?.id ?? 0, p)).length
    if (other > prints.length / 2) warnings.push('Most of these transactions are already in a different account. Check that you picked the right one.')
    const sum = (f: (n: number) => boolean) => parsed.rows.filter((r) => f(r.amountCents)).reduce((s, r) => s + Math.abs(r.amountCents), 0)
    const rules = this.rules()
    const accountId = account?.id ?? 0
    const dates = parsed.rows.map((r) => r.date).sort()
    return {
      bank: shown.bank, kind: shown.kind, kindSure, accountId: account?.id ?? null, flip, dateOrder: parsed.dateOrder,
      accountName: shown.name,
      newRows: parsed.rows.length - duplicates, duplicates, skipped: parsed.skipped, warnings,
      outCents: sum((n) => n < 0), inCents: sum((n) => n > 0), from: dates[0]!, to: dates.at(-1)!,
      sample: parsed.rows.slice(0, 6).map((r, i) => {
        const merchant = merchantName(r.description)
        const byRule = applyRules(rules, { ...r, merchant, accountId })
        return { date: r.date, merchant, amountCents: r.amountCents, category: byRule.category?.id ?? this.known(guessCategory({ ...r, account: shown, merchant })), tags: byRule.tags.map((t) => t.id), duplicate: dupes[i]! }
      }),
    }
  }

  import(o: ImportOptions): { added: number; duplicates: number; accountId: number; importId: number } {
    return this.db.transaction(() => {
      const { parsed, account, flip } = this.read(o)
      const shown = this.preview(o)
      let id = account?.id
      if (id === undefined) {
        let key = parsed.account.key
        for (let n = 2; this.db.prepare('SELECT 1 FROM accounts WHERE key = ?').get(key); n++) key = `${parsed.account.key}#${n}`
        id = Number(this.db.prepare('INSERT INTO accounts (key, name, bank, kind, flip) VALUES (?, ?, ?, ?, ?)').run(key, o.accountName?.trim() || shown.accountName, parsed.account.bank, parsed.account.kind, flip ? 1 : 0).lastInsertRowid)
      } else this.db.prepare('UPDATE accounts SET flip = ? WHERE id = ?').run(flip ? 1 : 0, id)
      const importId = Number(this.db.prepare('INSERT INTO imports (account_id, filename, created_at) VALUES (?, ?, ?)').run(id, o.filename, new Date().toISOString()).lastInsertRowid)
      const insert = this.db.prepare(`INSERT INTO transactions (account_id, import_id, date, description, merchant, amount_cents, category, category_source, fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, 'other', 'guess', ?) ON CONFLICT (account_id, fingerprint) DO NOTHING`)
      const prints = fingerprints(parsed.rows)
      let added = 0
      parsed.rows.forEach((r, i) => { added += insert.run(id, importId, r.date, r.description, merchantName(r.description), r.amountCents, prints[i]).changes })
      // Someone has seen these dates, or the file proved them, so the next ambiguous file from this account can be read the same way.
      if (parsed.dateOrder) this.saveSetting('dateOrders', { ...this.setting('dateOrders', {}), [this.accountKey(id)]: parsed.dateOrder })
      this.reapply()
      return { added, duplicates: parsed.rows.length - added, accountId: id, importId }
    })()
  }

  private accountKey = (id: number) => this.db.prepare('SELECT key FROM accounts WHERE id = ?').pluck().get(id) as string
  knownDateOrder = (account: number): DateOrder | null => this.setting<Record<string, DateOrder>>('dateOrders', {})[this.accountKey(account)] ?? null
  /** Another account whose files look the same as this one's. */
  hasTwin(id: number, kindSure: boolean) {
    const accounts = this.accounts()
    const account = accounts.find((a) => a.id === id)!
    return accounts.some((a) => account.looksLike(a, kindSure))
  }
  hasBetween = (account: number, from: string, to: string) => !!this.db.prepare('SELECT 1 FROM transactions WHERE account_id = ? AND date BETWEEN ? AND ?').get(account, from, to)

  // Files from the folder that are finished with, by their contents.
  private inboxFiles = () => this.setting<Record<string, InboxDone>>('inbox', {})
  inboxSeen = (id: string) => id in this.inboxFiles()
  inboxDone = (id: string, done: InboxDone) => this.saveSetting('inbox', { ...this.inboxFiles(), [id]: done })
  inboxLast = (): InboxDone | null => Object.values(this.inboxFiles()).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null

  private newsImports = () => Object.values(this.inboxFiles()).flatMap((f) => (f.news ? [f.news] : [])).filter((id) => this.db.prepare('SELECT 1 FROM transactions WHERE import_id = ?').get(id))
  inboxNews() {
    const ids = this.newsImports()
    const txns = ids.length ? this.transactions().filter((t) => ids.includes(t.importId)) : []
    return { files: ids.length, added: txns.length, touched: txns.filter((t) => t.locked).length }
  }
  /** The person has seen what came in by itself. The files stay finished either way, so they don't come straight back. */
  inboxSeenNews(remove: boolean) {
    this.db.transaction(() => {
      if (remove) for (const id of this.newsImports()) this.deleteImport(id)
      this.saveSetting('inbox', Object.fromEntries(Object.entries(this.inboxFiles()).map(([id, { news: _, ...f }]) => [id, f])))
    })()
  }

  /** Undo an import. An account with nothing left in it goes too, so a wrong guess can be started over. */
  deleteImport(id: number) {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM imports WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM accounts WHERE id NOT IN (SELECT account_id FROM imports) AND id NOT IN (SELECT account_id FROM rules WHERE account_id IS NOT NULL)').run()
      this.reapply()
    })()
  }

  /** An edit by hand answers whatever the rules were suggesting at that moment, so it doesn't bounce straight into the pile. */
  private byHand(ids: number[], summary: string, edit: (id: number) => void): Change {
    return this.recordEdit(ids, summary, () => {
      ids.forEach(edit)
      for (const s of this.suggestions()) if (ids.includes(s.txnId)) this.dismiss(s)
    })
  }
  setCategory(which: number | number[], category: string): Change {
    const ids = [which].flat()
    const name = this.db.prepare('SELECT name FROM categories WHERE id = ?').pluck().get(category) as string
    return this.byHand(ids, `${this.nameOf(ids)} moved to ${name}`, (id) => this.db.prepare("UPDATE transactions SET category = ?, category_source = 'hand', category_rule_id = NULL WHERE id = ?").run(category, id))
  }
  setTag(id: number, tag: number, on: boolean): Change {
    const name = this.db.prepare('SELECT name FROM tags WHERE id = ?').pluck().get(tag) as string
    return this.byHand([id], `${name} ${on ? 'added to' : 'taken off'} ${this.nameOf([id])}`, () => this.db.prepare(`INSERT INTO transaction_tags (transaction_id, tag_id, source, removed) VALUES (?, ?, 'hand', ?)
      ON CONFLICT (transaction_id, tag_id) DO UPDATE SET source = 'hand', rule_id = NULL, removed = excluded.removed`).run(id, tag, on ? 0 : 1))
  }
  /** Forget the edits made by hand and let the rules look after this one again. */
  unlock(id: number): Change {
    return this.recordEdit([id], `${this.nameOf([id])} left to your rules`, () => {
      this.db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(id)
      this.db.prepare('DELETE FROM reviewed WHERE transaction_id = ?').run(id)
      this.db.prepare("UPDATE transactions SET category_source = 'guess', category_rule_id = NULL WHERE id = ?").run(id)
      this.reapply()
    })
  }

  hasCategory = (id: string) => !!this.db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)
  hasTag = (id: number) => !!this.db.prepare('SELECT 1 FROM tags WHERE id = ?').get(id)

  saveCategory(c: Category) {
    this.db.prepare(`INSERT INTO categories (id, name, color, budget_cents, budget_period, position) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM categories))
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, color = excluded.color, budget_cents = excluded.budget_cents, budget_period = excluded.budget_period`).run(c.id, c.name, c.color, c.budgetCents, c.budgetPeriod)
  }
  deleteCategory(id: string): boolean {
    if ((FIXED_CATEGORIES as readonly string[]).includes(id)) return false
    this.db.transaction(() => {
      this.db.prepare("UPDATE transactions SET category = 'other', category_source = 'guess', category_rule_id = NULL WHERE category = ?").run(id)
      this.db.prepare('DELETE FROM categories WHERE id = ?').run(id)
      this.reapply()
    })()
    return true
  }
  addTag(name: string): Tag {
    this.db.prepare('INSERT INTO tags (name) VALUES (?) ON CONFLICT (name) DO NOTHING').run(name)
    return this.db.prepare('SELECT id, name FROM tags WHERE name = ?').get(name) as Tag
  }
  deleteTag = (id: number) => this.db.prepare('DELETE FROM tags WHERE id = ?').run(id)

  private writeRule(r: Rule): number {
    const values = [r.enabled ? 1 : 0, r.text, r.accountId, r.direction, r.minCents, r.maxCents, r.category]
    const id = Number(this.db.prepare(`INSERT INTO rules (id, enabled, text, account_id, direction, min_cents, max_cents, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled, text = excluded.text, account_id = excluded.account_id, direction = excluded.direction,
        min_cents = excluded.min_cents, max_cents = excluded.max_cents, category = excluded.category RETURNING id`).pluck().get(r.id || null, ...values))
    this.db.prepare('DELETE FROM rule_tags WHERE rule_id = ?').run(id)
    for (const t of r.tags) this.db.prepare('INSERT INTO rule_tags (rule_id, tag_id) VALUES (?, ?)').run(id, t)
    return id
  }
  private changeRule(id: number, summary: string, change: () => number): RuleResult {
    return this.db.transaction(() => {
      const before = this.rules().find((r) => r.id === id) ?? null
      if (id && !before) throw new Invalid('That rule is gone. Reload the page.')
      const waiting = new Set(this.suggestions().map((s) => s.txnId))
      const saved = change()
      const updated = this.reapply()
      const toCheck = this.suggestions().filter((s) => !waiting.has(s.txnId)).length
      const line = `${updated} updated${toCheck ? `, ${toCheck} to check` : ''}`
      const recorded = this.record('rule', `${summary}: ${line}`, { before, after: this.rules().find((r) => r.id === saved) ?? null })
      return { id: saved, updated, toCheck, change: recorded }
    })()
  }
  /** Saving a rule brings old transactions in line with it straight away. See reapply. */
  saveRule = (r: Rule): RuleResult => this.changeRule(r.id, r.id ? 'Rule changed' : 'New rule', () => this.writeRule(r))
  deleteRule = (id: number): RuleResult => this.changeRule(id, 'Rule deleted', () => { this.db.prepare('DELETE FROM rules WHERE id = ?').run(id); return id })

  renewals = () => this.db.prepare('SELECT key, status, cadence, at FROM renewals').all() as RenewalMark[]
  markRenewal = (m: RenewalMark) => this.db.prepare(`INSERT INTO renewals (key, status, cadence, at) VALUES (?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET status = excluded.status, cadence = COALESCE(excluded.cadence, cadence), at = excluded.at`).run(m.key, m.status, m.cadence, m.at)
  dismissedAlerts = () => this.setting<string[]>('dismissedAlerts', [])
  dismissAlert = (id: string) => this.saveSetting('dismissedAlerts', [...new Set([...this.dismissedAlerts(), id])].slice(-500))
  restoreAlert = (id: string) => this.saveSetting('dismissedAlerts', this.dismissedAlerts().filter((x) => x !== id))
  clearRenewal = (key: string) => this.db.prepare('DELETE FROM renewals WHERE key = ?').run(key)

  backup = (): Buffer => this.db.serialize()
}
