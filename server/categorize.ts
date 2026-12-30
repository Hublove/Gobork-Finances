import { daysBetween } from '../shared/dates.ts'
import { isOwnTransfer, type Account } from '../shared/accounts.ts'
import type { CategoryId } from '../shared/types.ts'

const NOISE = [
  /^(point of sale|pos)\s*-?\s*/i,
  /^(interac|visa debit)?\s*(retail purchase|purchase)\s*-?\s*/i,
  /^(electronic funds transfer|internet banking|automated banking machine|branch transaction)\s*-?\s*/i,
  /^(preauthorized debit|pre-authorized debit|pay|bill payment)\s+(?=\S)/i,
  /^(sq|tst|sp|pp|paypal|pos)\s*\*\s*/i,
  /^tst-\s*/i,
]
const CITY = /(?<=\S{3}.*)\s+(toronto|mississauga|brampton|scarborough|etobicoke|north york|markham|vaughan|oakville|burlington|hamilton|ottawa|london|kitchener|waterloo|guelph|barrie|montreal|quebec|vancouver|calgary|edmonton|winnipeg|halifax)$/i
const PROVINCE = /,?\s+(on|qc|bc|ab|mb|sk|ns|nb|nl|pe|yt|nt|nu)(\s+(ca|can|canada))?$/i

/** A short readable name, so the same shop groups together across visits and banks. */
export function merchantName(description: string): string {
  let s = description.split(' · ')[0]!.replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 2; i++) for (const n of NOISE) s = s.replace(n, '')
  s = s.replace(/\b\d{6,}\b/g, ' ').replace(/\*(?=\w*\d)\w+/g, ' ').replace(PROVINCE, '').replace(CITY, '').replace(/ \*(?=[a-z])/i, ' ')
  s = s.replace(/^e-?transfer\s+(?=\S{3})/i, '')
  s = s.replace(/\s*#\s*\w+.*$/, '').replace(/\s+\d{3,}\b.*$/, '').replace(/^\d{4,}\s+/, '').replace(/\*\w*\d\w*$/, '')
  // Reference codes such as P2C81 change on every charge.
  s = s.replace(/\s+(?=\w*\d)(?=\w*[a-z])\w{5,}$/i, '')
  s = s.replace(/\s+/g, ' ').replace(/[\s\-*,.]+$/, '').trim()
  if (s.length < 2) s = description.split(' · ')[0]!.trim()
  if (s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s\-/&(])([a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toUpperCase())
  return s.slice(0, 60)
}

const RULES: [CategoryId, RegExp][] = [
  ['loan', /student loan|nslsc|nslc|national student|osap|loan (pmt|payment)|prêt étudiant/i],
  ['groceries', /loblaw|no ?frills|metro\b|sobeys|freshco|food basics|farm boy|walmart|costco(?!.*gas)|save.?on|superstore|t&t|longo|iga\b|provigo|maxi\b|safeway|fortinos|zehrs|valu.?mart|whole foods|grocer|supermarket|instacart|voila/i],
  ['eating-out', /restaurant|tim hortons|starbucks|mcdonald|subway\b(?!.*transit)|uber ?\*? ?eats|doordash|skip ?the ?dishes|skipthedishes|a&w|wendy|burger|pizza|sushi|shawarma|cafe|café|coffee|bakery|\bpub\b|\bbar\b|grill|kitchen|popeyes|kfc|chipotle|osmow|harvey|dairy queen|pho\b|ramen|taco|thai|diner|bistro|brew/i],
  ['transport', /uber(?!.*eats)|lyft|presto|ttc\b|transit|translink|\bstm\b|go train|via rail|esso|shell\b|petro.?can|canadian tire gas|ultramar|costco gas|pioneer|parking|impark|greenp|green p|\bgas\b|407 ?etr|bixi|bike share|car ?wash|mr\.? lube/i],
  ['health', /pharma|shoppers drug|rexall|dental|dentist|clinic|physio|optical|doctor|hospital|massage|goodlife|gym|fitness|therapy|medical/i],
  ['home', /\brent\b|hydro|enbridge|rogers|bell (canada|mobility)|telus|fido|koodo|freedom mobile|virgin plus|public mobile|internet bill|insurance|insur\b|utilities|water bill|property|service charge|monthly fee|annual fee|membership fee|interest charge|overdraft|ikea|home depot|rona\b|lowe'?s/i],
  ['fun', /netflix|spotify|disney|crave|prime video|youtube|apple\.com|itunes|steam|playstation|nintendo|xbox|cineplex|cinema|theatre|ticketmaster|eventbrite|concert|bowling|twitch|patreon|audible|lcbo|beer store|\bsaq\b|museum|airbnb|hotel|air canada|westjet|porter air|expedia/i],
  ['shopping', /amazon|amzn|best buy|canadian tire|winners|homesense|marshalls|h&m|zara|uniqlo|dollarama|staples|indigo|chapters|sephora|nike|adidas|lululemon|simons|hudson|aritzia|sport ?chek|value village|etsy|ebay|shein|temu|aliexpress|old navy|\bgap\b|shopify|apple store/i],
]
const TRANSFERISH = /transfer|e-?tfr|etransfer|payment|\beft\b|\baft\b|deposit|withdraw|internet banking|interac|virement/i

export interface Categorizable { id: number; account: Account; date: string; description: string; merchant: string; amountCents: number }

/** The built-in guess, from the words alone. Saved rules are checked before this. */
export function guessCategory(t: Omit<Categorizable, 'id' | 'date'>): CategoryId {
  const movement = t.account.movement(t.description, t.amountCents)
  if (movement) return movement
  for (const [category, pattern] of RULES) if (pattern.test(`${t.description} ${t.merchant}`)) return category
  return 'other'
}

/**
 * Money leaving one of your accounts and landing in another within four days is a move, not spending.
 * Both sides have to look like transfers, so a purchase and an unrelated refund never pair up.
 */
export function findTransferPairs(txns: Categorizable[]): Set<number> {
  const looks = (t: Categorizable) => TRANSFERISH.test(t.description) || isOwnTransfer(t.description)
  const incoming = new Map<number, Categorizable[]>()
  for (const t of txns) if (t.amountCents > 0 && looks(t)) incoming.set(t.amountCents, [...(incoming.get(t.amountCents) ?? []), t])
  const paired = new Set<number>()
  for (const out of txns.filter((t) => t.amountCents < 0 && looks(t)).sort((a, b) => a.date.localeCompare(b.date))) {
    const match = (incoming.get(-out.amountCents) ?? [])
      .filter((t) => !paired.has(t.id) && t.account.id !== out.account.id && Math.abs(daysBetween(out.date, t.date)) <= 4)
      .sort((a, b) => Math.abs(daysBetween(out.date, a.date)) - Math.abs(daysBetween(out.date, b.date)))[0]
    if (match) { paired.add(out.id); paired.add(match.id) }
  }
  return paired
}
