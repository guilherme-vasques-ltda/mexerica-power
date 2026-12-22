import { PluginDenied } from './context'
import { definePlugin } from './manifest'

import type {
  JsonObject,
  LogFields,
  PluginCollection,
  PluginContext,
  SettingValue,
  StorageFilter,
} from './context'
import type { PluginManifest, PluginManifestInput } from './manifest'

export type FakeClock = { now(): number; advance(ms: number): number }

export function createFakeClock(start = Date.UTC(2026, 0, 1)): FakeClock {
  let current = start

  return {
    now: () => current,
    advance(ms) {
      current += ms

      return current
    },
  }
}

export function manifestFixture(overrides: Partial<PluginManifestInput> = {}): PluginManifestInput {
  return {
    schemaVersion: 1,
    apiVersion: 1,
    id: 'acme.notes',
    name: 'Notes',
    description: 'Keeps team notes.',
    version: '1.0.0',
    origin: 'installed',
    kind: ['page', 'tool'],
    entry: { backend: 'acme.notes', client: 'acme.notes' },
    slots: [{ id: 'main', slot: 'page', order: 0 }],
    permissions: [
      { operation: 'read', resource: 'notes', scopes: ['team'], purpose: 'List the team notes.' },
    ],
    http: { hosts: ['api.example.com'] },
    settings: [{ key: 'density', type: 'enum', label: 'Density', options: ['compact', 'roomy'] }],
    secrets: [{ name: 'NOTES_TOKEN', required: true }],
    tools: [
      {
        name: 'acme.notes.list',
        description: 'Lists notes.',
        effect: 'read',
        input: { type: 'object', properties: {} },
      },
    ],
    events: { publish: ['acme.notes.changed'], subscribe: [] },
    routes: [{ id: 'sync', method: 'POST', path: '/sync' }],
    jobs: [{ id: 'refresh', everySeconds: 3600, timeoutSeconds: 60 }],
    ...overrides,
  }
}

export const validManifest = (overrides: Partial<PluginManifestInput> = {}): PluginManifest =>
  definePlugin(manifestFixture(overrides))

export type TestLogEntry = {
  level: 'debug' | 'info' | 'warn' | 'error'
  event: string
  fields: LogFields
}

export type TestContextOptions = {
  teamId?: string
  settings?: Record<string, SettingValue>
  /** "<operation>:<resource>" pairs that `grants.check` answers yes to. */
  grants?: readonly string[]
}

export type TestContext = {
  ctx: PluginContext
  logs: TestLogEntry[]
  /** Everything stored through `ctx.storage`, by collection and key. */
  stored(): Record<string, Record<string, JsonObject>>
  /** Aborts `ctx.signal`, as the host does when the instance is switched off. */
  cancel(): void
}

const matches = (value: JsonObject, filter: StorageFilter) =>
  Object.entries(filter).every(([key, expected]) => value[key] === expected)

/**
 * An in-memory `ctx` for plugin unit tests. Storage and settings work; secrets, network, events,
 * jobs and notifications are refused the way the host refuses them, so a plugin that needs them
 * fails here too.
 */
export function createTestContext(
  manifest: PluginManifest,
  options: TestContextOptions = {},
): TestContext {
  const controller = new AbortController()
  const collections = new Map<string, Map<string, JsonObject>>()
  const logs: TestLogEntry[] = []
  const settings: Record<string, SettingValue> = {
    ...Object.fromEntries(
      manifest.settings.flatMap((s) => (s.default === undefined ? [] : [[s.key, s.default]])),
    ),
    ...options.settings,
  }
  const live = () => {
    if (controller.signal.aborted) throw new PluginDenied('cancelled')
  }
  const refuse = (): never => {
    throw new PluginDenied('not_available')
  }
  const collection = (name: string): PluginCollection => {
    const rows = collections.get(name) ?? new Map<string, JsonObject>()

    collections.set(name, rows)

    return {
      async get(id) {
        live()

        return rows.has(id) ? structuredClone(rows.get(id)) : undefined
      },
      async put(id, value) {
        live()
        rows.set(id, structuredClone(value))
      },
      async delete(id) {
        live()
        rows.delete(id)
      },
      async find(filter = {}, { limit = 100 } = {}) {
        live()

        return [...rows.values()]
          .filter((value) => matches(value, filter))
          .slice(0, limit)
          .map((value) => structuredClone(value))
      },
    }
  }
  const log =
    (level: TestLogEntry['level']) =>
    (event: string, fields: LogFields = {}) => {
      logs.push({ level, event, fields })
    }

  const ctx: PluginContext = {
    teamId: options.teamId ?? 'team-test',
    pluginId: manifest.id,
    instanceId: 'main',
    signal: controller.signal,
    logger: { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') },
    settings: {
      async get() {
        live()

        return { ...settings }
      },
      async update(patch) {
        live()
        Object.assign(settings, patch)
      },
    },
    secrets: {
      has: async () => false,
      use: async () => {
        throw new PluginDenied('secret_missing')
      },
    },
    storage: { collection },
    http: {
      fetch: async () => {
        throw new PluginDenied('network_unavailable')
      },
    },
    events: { publish: refuse, subscribe: refuse },
    tools: { register: refuse },
    notifications: { send: refuse },
    grants: {
      check: async (operation, resource) => !!options.grants?.includes(`${operation}:${resource}`),
    },
    jobs: { schedule: refuse, cancel: refuse },
  }

  return {
    ctx,
    logs,
    stored: () =>
      Object.fromEntries(
        [...collections].map(([name, rows]) => [
          name,
          Object.fromEntries(structuredClone([...rows])),
        ]),
      ),
    cancel: () => controller.abort(),
  }
}
