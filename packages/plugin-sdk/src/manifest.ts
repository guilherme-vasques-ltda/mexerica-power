import { z } from 'zod'

export const SCHEMA_VERSION = 1
export const API_VERSION = 1

export const PLUGIN_KINDS = [
  'page',
  'connector',
  'channel',
  'tool',
  'trigger',
  'delegation',
  'widget',
] as const
export const PLUGIN_ORIGINS = ['builtin', 'installed', 'remote'] as const
export const SLOT_KINDS = ['page', 'sidebar', 'settings', 'widget', 'contextAction'] as const
export const SCOPE_KINDS = ['team', 'user', 'bot', 'channel'] as const
export const TOOL_EFFECTS = ['read', 'create', 'edit', 'delete', 'send', 'unknown'] as const

export const RESERVED_NAMESPACES = [
  'mexerica',
  'mexerica-plugins',
  'nuphos',
  'core',
  'system',
  'plugin',
  'plugins',
  'v1',
] as const

/** The brand prefix, however it is cased or written with look-alike characters. */
export const claimsBrand = (text: string) =>
  text.normalize('NFKC').toLowerCase().startsWith('mexerica')

export const LIMITS = {
  documentBytes: 64 * 1024,
  depth: 8,
  schemaBytes: 4 * 1024,
  schemaDepth: 4,
  text: 280,
  name: 80,
  items: 32,
  hosts: 16,
  minJobSeconds: 60,
  maxJobSeconds: 900,
} as const

export type PluginKind = (typeof PLUGIN_KINDS)[number]
export type PluginOrigin = (typeof PLUGIN_ORIGINS)[number]
export type ToolEffect = (typeof TOOL_EFFECTS)[number]

const segment = '[a-z][a-z0-9-]{0,31}'
const idPattern = new RegExp(`^${segment}(\\.${segment}){1,3}$`)
const refPattern = new RegExp(`^${segment}(\\.${segment}){0,3}$`)
const fileLike = /\.(?:[cm]?[jt]sx?|json|node|exe|sh|wasm|html?)$/
const hostLabel = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const hostPattern = new RegExp(`^(?:${hostLabel}\\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$`)
const ipLike = /^[0-9.]+$/

export const pluginId = z
  .string()
  .max(LIMITS.name)
  .regex(idPattern, 'id must be lowercase dotted segments such as "team.notes"')

export function namespaceOf(id: string): string {
  return id.split('.')[0] ?? ''
}

export const isReservedNamespace = (id: string) =>
  (RESERVED_NAMESPACES as readonly string[]).includes(namespaceOf(id))

const registeredRef = z
  .string()
  .max(LIMITS.name)
  .regex(refPattern, 'entry must be a registered id, not a path')
  .refine((value) => !fileLike.test(value), 'entry must be a registered id, not a file')

const text = z.string().trim().min(1).max(LIMITS.text)
const label = z.string().trim().min(1).max(LIMITS.name)
const localName = z.string().regex(new RegExp(`^${segment}$`))
const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).max(LIMITS.items)

const host = z
  .string()
  .max(253)
  .refine((value) => !value.includes('*'), 'wildcard hosts are not allowed')
  .refine((value) => !ipLike.test(value) && value !== 'localhost', 'host must be a domain name')
  .refine((value) => hostPattern.test(value), 'host must be an exact lowercase domain name')

export const jsonDepth = (value: unknown, limit: number, depth = 1): boolean => {
  if (value === null || typeof value !== 'object') return true
  if (depth > limit) return false

  return Object.values(value).every((child) => jsonDepth(child, limit, depth + 1))
}

const boundedSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= LIMITS.schemaBytes, 'schema too large')
  .refine((value) => jsonDepth(value, LIMITS.schemaDepth), 'schema too deep')

const permission = z
  .object({
    operation: z.enum(['read', 'create', 'edit', 'delete', 'send']),
    resource: label,
    scopes: z.array(z.enum(SCOPE_KINDS)).min(1).max(SCOPE_KINDS.length),
    purpose: text,
  })
  .strict()

const slot = z
  .object({
    id: localName,
    slot: z.enum(SLOT_KINDS),
    order: z.number().int().min(0).max(1000).default(0),
    requires: label.optional(),
  })
  .strict()

const setting = z
  .object({
    key: localName,
    type: z.enum(['boolean', 'string', 'number', 'enum']),
    label,
    options: z.array(label).min(1).max(16).optional(),
    default: z.union([z.boolean(), z.number(), z.string().max(LIMITS.text)]).optional(),
  })
  .strict()
  .refine((s) => (s.type === 'enum') === Boolean(s.options), 'options belong to enum settings only')

const secret = z
  .object({
    name: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/, 'secret names are UPPER_SNAKE_CASE'),
    required: z.boolean().default(false),
  })
  .strict()

const tool = z
  .object({
    name: z
      .string()
      .max(LIMITS.name)
      .regex(idPattern, 'tool names are qualified: "<plugin id>.<tool>"'),
    description: text,
    effect: z.enum(TOOL_EFFECTS).default('unknown'),
    approval: z.boolean().optional(),
    input: boundedSchema,
    output: boundedSchema.optional(),
  })
  .strict()

const route = z
  .object({
    id: localName,
    method: z.enum(['GET', 'POST']),
    path: z
      .string()
      .max(LIMITS.name)
      .regex(/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+){0,3}$/, 'route paths are relative and lowercase')
      .refine((path) => path.split('/')[1] !== 'v1', 'v1 is reserved'),
  })
  .strict()

const job = z
  .object({
    id: localName,
    everySeconds: z.number().int().min(LIMITS.minJobSeconds).max(86400),
    timeoutSeconds: z.number().int().min(1).max(LIMITS.maxJobSeconds),
  })
  .strict()

const eventName = z.string().max(LIMITS.name).regex(idPattern)

const hasDuplicates = (values: readonly string[]) => new Set(values).size !== values.length

export const manifestSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    apiVersion: z.literal(API_VERSION),
    id: pluginId,
    name: label,
    description: text,
    version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, 'version must be semantic'),
    origin: z.enum(PLUGIN_ORIGINS),
    kind: z.array(z.enum(PLUGIN_KINDS)).min(1).max(PLUGIN_KINDS.length),
    entry: z
      .object({ backend: registeredRef.optional(), client: registeredRef.optional() })
      .strict(),
    slots: list(slot).default([]),
    permissions: list(permission).default([]),
    http: z
      .object({ hosts: z.array(host).max(LIMITS.hosts) })
      .strict()
      .default({ hosts: [] }),
    settings: list(setting).default([]),
    secrets: list(secret).default([]),
    tools: list(tool).default([]),
    events: z
      .object({ publish: list(eventName).default([]), subscribe: list(eventName).default([]) })
      .strict()
      .prefault({}),
    routes: list(route).default([]),
    jobs: list(job).default([]),
  })
  .strict()
  .superRefine((m, ctx) => {
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })

    if (isReservedNamespace(m.id) && m.origin !== 'builtin') {
      fail(['id'], 'namespace is reserved for built-in plugins')
    }
    if (m.origin !== 'builtin' && claimsBrand(m.id)) fail(['id'], 'the mexerica prefix is reserved')
    if (m.origin !== 'builtin' && claimsBrand(m.name))
      fail(['name'], 'the mexerica prefix is reserved')
    if (m.origin === 'remote' && m.entry.client)
      fail(['entry', 'client'], 'remote plugins ship no client code')
    if (m.origin === 'remote' && !m.http.hosts.length)
      fail(['http', 'hosts'], 'remote plugins declare their host')
    if (m.tools.length && !m.kind.includes('tool')) fail(['kind'], 'tools require kind "tool"')
    if (m.slots.length && !m.entry.client && m.origin !== 'remote')
      fail(['entry', 'client'], 'slots need a client entry')
    if (hasDuplicates(m.kind)) fail(['kind'], 'duplicate kind')
    if (hasDuplicates(m.http.hosts)) fail(['http', 'hosts'], 'duplicate host')
    for (const [key, items] of [
      ['slots', m.slots.map((s) => s.id)],
      ['settings', m.settings.map((s) => s.key)],
      ['secrets', m.secrets.map((s) => s.name)],
      ['tools', m.tools.map((t) => t.name)],
      ['routes', m.routes.map((r) => r.id)],
      ['jobs', m.jobs.map((j) => j.id)],
    ] as const) {
      if (hasDuplicates(items)) fail([key], `duplicate ${key} entry`)
    }
    m.tools.forEach((t, index) => {
      if (!t.name.startsWith(`${m.id}.`))
        fail(['tools', index, 'name'], 'tool name must start with the plugin id')
    })
    m.events.publish.forEach((name, index) => {
      if (!name.startsWith(`${m.id}.`))
        fail(['events', 'publish', index], 'published events start with the plugin id')
    })
  })

export type PluginManifest = z.output<typeof manifestSchema>
export type PluginManifestInput = z.input<typeof manifestSchema>

export type ManifestResult =
  { ok: true; manifest: PluginManifest } | { ok: false; issues: string[] }

export function validateManifest(input: unknown): ManifestResult {
  let size: number

  try {
    size = JSON.stringify(input)?.length ?? 0
  } catch {
    return { ok: false, issues: ['manifest is not serializable'] }
  }
  if (size > LIMITS.documentBytes) return { ok: false, issues: ['manifest too large'] }
  if (!jsonDepth(input, LIMITS.depth)) return { ok: false, issues: ['manifest too deep'] }
  const parsed = manifestSchema.safeParse(input)

  if (parsed.success) return { ok: true, manifest: parsed.data }

  return {
    ok: false,
    issues: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    ),
  }
}

export function definePlugin(input: PluginManifestInput): Readonly<PluginManifest> {
  const result = validateManifest(input)

  if (!result.ok) throw new Error(`Invalid plugin manifest: ${result.issues.join('; ')}`)

  return Object.freeze(result.manifest)
}

export const isReadOnlyTool = (tool: { effect?: ToolEffect }): boolean => tool.effect === 'read'

export const toolNeedsApproval = (tool: { effect?: ToolEffect; approval?: boolean }): boolean =>
  tool.approval ?? !isReadOnlyTool(tool)
