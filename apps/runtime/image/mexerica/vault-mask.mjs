// Masks Vault values in what leaves an agent's tools: the runtime keeps only their prints
// (length, a rolling hash and an HMAC under a random key), never a value, and swaps a match
// for [vault:NAME]. With no item opened it returns at once, so it costs nothing.
import { createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Shorter values are left alone: ordinary text would match them. */
export const MIN_MASKED = 8
// Two polynomial hashes over 32-bit integers: fast, and the HMAC settles any collision.
const B1 = 0x01000193
const B2 = 0x5bd1e995
// A cheap first look before the exact one: most windows stop at this table.
const FILTER = 0xfffff

const both = (h1, h2) => (h1 >>> 0) * 2 ** 21 + (h2 >>> 11)

const hashes = (text, length) => {
  let h1 = 0
  let h2 = 0

  for (let i = 0; i < length; i++) {
    h1 = (Math.imul(h1, B1) + text.charCodeAt(i)) | 0
    h2 = (Math.imul(h2, B2) + text.charCodeAt(i)) | 0
  }

  return [h1, h2]
}

const power = (base, exponent) => {
  let out = 1

  for (let i = 0; i < exponent; i++) out = Math.imul(out, base)

  return out
}

const hmac = (key, text) => createHmac('sha256', key).update(text).digest('hex')

/** What a value can look like in output: as it is, cut, and encoded. */
export function valueVariants(value) {
  const out = new Set()
  const add = (text) => text.length >= MIN_MASKED && out.add(text)
  const bytes = Buffer.from(value, 'utf8')

  add(value)
  if (value.length >= 24) {
    add(value.slice(0, 16))
    add(value.slice(-16))
  }
  // Inside a longer base64 text the value starts at any of 3 byte offsets.
  for (const [offset, lead] of [
    [0, 0],
    [1, 2],
    [2, 3],
  ]) {
    const encoded = Buffer.concat([Buffer.alloc(offset), bytes])
      .toString('base64')
      .replace(/=+$/, '')
    const body = encoded.slice(lead, encoded.length - ((offset + bytes.length) % 3 === 0 ? 0 : 1))

    add(body)
    add(body.replaceAll('+', '-').replaceAll('/', '_'))
  }
  add(bytes.toString('base64'))
  add(bytes.toString('base64').replace(/=+$/, ''))
  add(bytes.toString('base64url'))
  add(bytes.toString('hex'))
  add(bytes.toString('hex').toUpperCase())
  add(encodeURIComponent(value))
  add(JSON.stringify(value).slice(1, -1))

  return [...out]
}

/** The prints of `value` under `key`: enough to find it again, not to read it. */
export function valuePrints(key, value) {
  return valueVariants(value).map((text) => ({
    length: text.length,
    hash: both(...hashes(text, text.length)),
    filter: hashes(text, text.length)[1] & FILTER,
    mac: hmac(key, text),
  }))
}

/** Adds `name`'s prints to the masks file (0600), creating it with a fresh key. */
export function rememberVaultValue(file, name, value) {
  let masks

  try {
    masks = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    masks = { key: randomBytes(32).toString('hex'), items: {} }
  }
  masks.items[name] = valuePrints(Buffer.from(masks.key, 'hex'), value)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const next = join(dirname(file), `.masks-${randomBytes(6).toString('hex')}`)

  writeFileSync(next, JSON.stringify(masks), { mode: 0o600 })
  renameSync(next, file)
}

/** Every line break and shell continuation dropped, with where each kept character came from. */
function squeeze(text) {
  if (!/[\r\n]/.test(text)) return { flat: text, from: null }
  let flat = ''
  const from = []

  for (let i = 0; i < text.length; i++) {
    const char = text[i]

    if (char === '\r' || char === '\n') continue
    if (char === '\\' && (text[i + 1] === '\n' || text[i + 1] === '\r')) continue
    flat += char
    from.push(i)
  }

  return { flat, from }
}

/** `text` with every Vault value the masks know swapped for [vault:NAME]. */
export function maskWith(masks, text) {
  if (!masks || typeof text !== 'string' || text.length < MIN_MASKED) return text
  const { key, byLength } = masks
  const { flat, from } = squeeze(text)
  const origin = (at) => (from ? from[at] : at)
  const spans = []

  for (const [length, { prints, seen }] of byLength) {
    if (length > flat.length) continue
    const top1 = power(B1, length - 1)
    const top2 = power(B2, length - 1)
    let [h1, h2] = hashes(flat, length)

    for (let at = 0; ; at++) {
      const found = seen[h2 & FILTER] === 1 ? prints.get(both(h1, h2)) : undefined

      if (found) {
        const name = found.get(hmac(key, flat.slice(at, at + length)))

        if (name) spans.push({ start: origin(at), end: origin(at + length - 1) + 1, name })
      }
      if (at + length >= flat.length) break
      const out = flat.charCodeAt(at)
      const next = flat.charCodeAt(at + length)

      h1 = (Math.imul(h1 - Math.imul(out, top1), B1) + next) | 0
      h2 = (Math.imul(h2 - Math.imul(out, top2), B2) + next) | 0
    }
  }
  if (!spans.length) return text
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  let masked = ''
  let copied = 0

  for (const span of spans) {
    if (span.start < copied) continue
    masked += `${text.slice(copied, span.start)}[vault:${span.name}]`
    copied = span.end
  }

  return masked + text.slice(copied)
}

/** Masks in the shape `maskWith` reads, from the file's contents; null when there is none. */
export function loadMasks(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
  const byLength = new Map()

  for (const [name, prints] of Object.entries(parsed?.items ?? {}))
    for (const { length, hash, filter, mac } of prints) {
      if (!byLength.has(length))
        byLength.set(length, { prints: new Map(), seen: new Uint8Array(FILTER + 1) })
      const { prints: byHash, seen } = byLength.get(length)

      seen[filter] = 1

      if (!byHash.has(hash)) byHash.set(hash, new Map())
      byHash.get(hash).set(mac, name)
    }

  return byLength.size ? { key: Buffer.from(parsed.key, 'hex'), byLength } : null
}

/** A masker for `file`: it reads the file again only when it changes, and is a no-op without one. */
export function vaultMasker(file) {
  let seen = null
  let masks = null
  const current = () => {
    if (!file) return null
    try {
      const { ino, mtimeMs } = statSync(file)
      // Each save renames a new file in, so its inode changes even within the same millisecond.
      const stamp = `${ino}:${mtimeMs}`

      if (stamp !== seen) {
        masks = loadMasks(readFileSync(file, 'utf8'))
        seen = stamp
      }
    } catch {
      masks = null
      seen = null
    }

    return masks
  }
  const deep = (value, active) => {
    if (typeof value === 'string') return maskWith(active, value)
    if (Array.isArray(value)) return value.map((item) => deep(item, active))
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deep(v, active)]))

    return value
  }

  return {
    text: (text) => maskWith(current(), text),
    /** Every string in a JSON-RPC message, keys left as they are. */
    message: (message) => {
      const active = current()

      return active ? deep(message, active) : message
    },
  }
}
