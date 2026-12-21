import { definePlugin } from './manifest'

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
