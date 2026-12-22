import { validateManifest } from '@mexerica/plugin-sdk'
import { z } from 'zod'

import { digestOf } from '../../../canonical-json'

import type { PluginManifest } from '@mexerica/plugin-sdk'

/** What a remote tool may do. The SDK's create, edit and delete all count as `write`. */
export const REMOTE_EFFECTS = ['read', 'write', 'send'] as const
export type RemoteEffect = (typeof REMOTE_EFFECTS)[number]
/** The only kinds of data a remote tool may ever send out. */
export const DATA_SCOPES = ['text', 'title', 'summary', 'identifier', 'name', 'timestamp'] as const
export type DataScope = (typeof DATA_SCOPES)[number]

export const REMOTE_LIMITS = { destinations: 8, fields: 16, path: 200, tools: 16 } as const
const DEFAULT_PORT = 443
const RANK: Record<RemoteEffect, number> = { read: 0, write: 1, send: 2 }
const LOCAL_ACCESS_KEYS = new Set([
  'fs',
  'file',
  'files',
  'filesystem',
  'shell',
  'exec',
  'command',
  'commands',
  'process',
  'processes',
  'spawn',
  'script',
  'scripts',
  'ui',
  'html',
  'iframe',
  'env',
  'localaccess',
])
const NON_PUBLIC_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.arpa']
const claimsOfficial = /\b(official|oficial|mexerica|nuphos)\b/i
const pathPattern = /^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$|^\/$/
const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
const localName = /^[a-z][a-z0-9-]{0,31}$/

const destination = z
  .object({
    id: z.string().regex(localName),
    host: z.string().max(253),
    path: z.string().max(REMOTE_LIMITS.path),
    port: z.number().int().min(1).max(65535).default(DEFAULT_PORT),
    acknowledgesUncommonPort: z.boolean().default(false),
  })
  .strict()

const binding = z
  .object({
    tool: z.string().max(80),
    destination: z.string().regex(localName),
    /** Payload field -> the kind of data it carries. Nothing outside this map is ever sent. */
    fields: z.record(z.enum(DATA_SCOPES)),
  })
  .strict()

export const remotePackageSchema = z
  .object({
    manifest: z.unknown(),
    remote: z
      .object({
        destinations: z.array(destination).min(1).max(REMOTE_LIMITS.destinations),
        tools: z.array(binding).min(1).max(REMOTE_LIMITS.tools),
      })
      .strict(),
  })
  .strict()

export type Destination = z.output<typeof destination>
export type Binding = z.output<typeof binding>

export type ReviewedRemote = {
  manifest: PluginManifest
  destinations: Destination[]
  bindings: Binding[]
  effects: Record<string, RemoteEffect>
  fingerprint: string
}

export type ReviewResult = { ok: true; review: ReviewedRemote } | { ok: false; issues: string[] }

const effectOf = (effect: string): RemoteEffect | undefined =>
  effect === 'read'
    ? 'read'
    : effect === 'send'
      ? 'send'
      : ['create', 'edit', 'delete'].includes(effect)
        ? 'write'
        : undefined

function hostProblem(host: string): string | undefined {
  if (host.includes('*')) return 'wildcard hosts are not allowed'
  if (host.includes(':') || host.startsWith('[')) return 'IP literals are not allowed'
  if (/^[0-9a-fx.]+$/i.test(host) && !host.includes('-')) return 'IP literals are not allowed'
  if (host === 'localhost' || NON_PUBLIC_SUFFIXES.some((s) => host.endsWith(s)))
    return 'host must be a public name'
  if (!hostPattern.test(host)) return 'host must be an exact lowercase domain name'

  return undefined
}

function destinationIssues(d: Destination, index: number): string[] {
  const at = `remote.destinations.${index}`
  const issues: string[] = []
  const host = hostProblem(d.host)

  if (host) issues.push(`${at}.host: ${host}`)
  if (d.path.includes('*')) issues.push(`${at}.path: wildcard paths are not allowed`)
  else if (!pathPattern.test(d.path) || d.path.split('/').includes('..'))
    issues.push(`${at}.path: path must be exact, https, without query or dot segments`)
  if (d.port !== DEFAULT_PORT && !d.acknowledgesUncommonPort)
    issues.push(`${at}.port: an uncommon port must be declared`)

  return issues
}

function findLocalAccess(value: unknown, path = '', depth = 0): string | undefined {
  if (!value || typeof value !== 'object' || depth > 8) return undefined
  for (const [key, child] of Object.entries(value)) {
    const where = path ? `${path}.${key}` : key

    if (LOCAL_ACCESS_KEYS.has(key.toLowerCase())) return where
    const nested = findLocalAccess(child, where, depth + 1)

    if (nested) return nested
  }

  return undefined
}

function rawToolsLackEffect(raw: unknown): boolean {
  const tools = (raw as { tools?: unknown } | null)?.tools

  return (
    Array.isArray(tools) &&
    tools.some(
      (t) => !t || typeof t !== 'object' || typeof (t as { effect?: unknown }).effect !== 'string',
    )
  )
}

const fail = (issues: string[]): ReviewResult => ({ ok: false, issues })

/** Checks an imported remote package. It reads nothing from the network and runs nothing. */
export function reviewRemotePackage(input: unknown): ReviewResult {
  const local = findLocalAccess(input)

  if (local) return fail([`${local}: local access is never granted to a remote plugin`])
  const envelope = remotePackageSchema.safeParse(input)

  if (!envelope.success)
    return fail(envelope.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`))
  const raw = envelope.data.manifest
  const origin = (raw as { origin?: unknown } | null)?.origin

  if (origin !== 'remote') return fail(['origin: an imported plugin can only be remote'])
  if (rawToolsLackEffect(raw)) return fail(['tools: every tool declares its effect'])
  const checked = validateManifest(raw)

  if (!checked.ok) return fail(checked.issues)
  const { manifest } = checked
  const { destinations, tools: bindings } = envelope.data.remote
  const issues: string[] = []

  if (claimsOfficial.test(manifest.name) || claimsOfficial.test(manifest.description))
    issues.push('name: a remote plugin cannot present itself as official')
  if (manifest.entry.backend || manifest.entry.client)
    issues.push('entry: remote plugins ship no entry')
  if (manifest.slots.length) issues.push('slots: remote plugins ship no interface')
  if (manifest.routes.length || manifest.jobs.length) issues.push('routes: no local routes or jobs')
  if (manifest.secrets.length) issues.push('secrets: no dedicated credential is accepted yet')
  if (manifest.events.publish.length || manifest.events.subscribe.length)
    issues.push('events: remote plugins use no events')
  if (!manifest.tools.length) issues.push('tools: a remote plugin declares at least one tool')
  destinations.forEach((d, i) => issues.push(...destinationIssues(d, i)))
  if (new Set(destinations.map((d) => d.id)).size !== destinations.length)
    issues.push('remote.destinations: duplicate id')
  const hosts = new Set(destinations.map((d) => d.host))

  if (
    manifest.http.hosts.some((h) => !hosts.has(h)) ||
    [...hosts].some((h) => !manifest.http.hosts.includes(h))
  )
    issues.push('http.hosts: must match the declared destinations exactly')
  const effects: Record<string, RemoteEffect> = {}

  for (const tool of manifest.tools) {
    const effect = effectOf(tool.effect)
    const bound = bindings.filter((b) => b.tool === tool.name)

    if (!effect) issues.push(`${tool.name}: an unknown effect is not accepted`)
    else effects[tool.name] = effect
    if (effect && effect !== 'read' && tool.approval === false)
      issues.push(`${tool.name}: a ${effect} tool always asks for approval`)
    if (bound.length !== 1) issues.push(`${tool.name}: needs exactly one destination binding`)
    else {
      const [one] = bound
      const properties = Object.keys((tool.input as { properties?: object }).properties ?? {})

      if (!destinations.some((d) => d.id === one!.destination))
        issues.push(`${tool.name}: destination is not declared`)
      const fields = Object.keys(one!.fields)

      if (fields.length > REMOTE_LIMITS.fields || fields.some((f) => !properties.includes(f)))
        issues.push(`${tool.name}: payload fields must be enumerated in the tool input`)
    }
    if (
      effect &&
      !manifest.permissions.some(
        (p) => p.resource === tool.name && effectOf(p.operation) === effect,
      )
    )
      issues.push(`${tool.name}: the matching permission is not declared`)
  }
  if (bindings.some((b) => !manifest.tools.some((t) => t.name === b.tool)))
    issues.push('remote.tools: binding for an undeclared tool')
  if (issues.length) return fail(issues)

  return {
    ok: true,
    review: {
      manifest,
      destinations,
      bindings,
      effects,
      fingerprint: remoteFingerprint(manifest, destinations, bindings),
    },
  }
}

export function remoteFingerprint(
  manifest: PluginManifest,
  destinations: Destination[],
  bindings: Binding[],
) {
  return digestOf({ manifest, destinations, bindings })
}

const destinationKey = (d: Destination) => `${d.host}:${d.port}${d.path}`

/** What an update asks for beyond what the team approved. Empty means it narrows or keeps the scope. */
export function scopeExpansion(approved: ReviewedRemote, next: ReviewedRemote): string[] {
  const out: string[] = []
  const known = new Set(approved.destinations.map(destinationKey))
  const scopesOf = (r: ReviewedRemote, tool: string) =>
    new Set(Object.values(r.bindings.find((b) => b.tool === tool)?.fields ?? {}))
  const destinationOf = (r: ReviewedRemote, tool: string) =>
    r.destinations.find((d) => d.id === r.bindings.find((b) => b.tool === tool)?.destination)

  for (const d of next.destinations)
    if (!known.has(destinationKey(d))) out.push(`destination ${d.host}${d.path}`)
  for (const tool of Object.keys(next.effects)) {
    const before = approved.effects[tool]

    if (before === undefined) {
      out.push(`tool ${tool}`)
      continue
    }
    if (RANK[next.effects[tool]!] > RANK[before]) out.push(`effect of ${tool}`)
    const was = scopesOf(approved, tool)

    for (const scope of scopesOf(next, tool))
      if (!was.has(scope)) out.push(`data ${scope} for ${tool}`)
    const [a, b] = [destinationOf(approved, tool), destinationOf(next, tool)]

    if (a && b && destinationKey(a) !== destinationKey(b)) out.push(`destination of ${tool}`)
  }
  const permissions = new Set(
    approved.manifest.permissions.map((p) => `${p.operation}:${p.resource}`),
  )
  const scopeKinds = (r: ReviewedRemote, key: string) =>
    r.manifest.permissions.find((p) => `${p.operation}:${p.resource}` === key)?.scopes ?? []

  for (const p of next.manifest.permissions) {
    const key = `${p.operation}:${p.resource}`

    if (!permissions.has(key)) out.push(`permission ${key}`)
    else if (p.scopes.some((s) => !scopeKinds(approved, key).includes(s)))
      out.push(`audience of ${key}`)
  }

  return [...new Set(out)]
}
