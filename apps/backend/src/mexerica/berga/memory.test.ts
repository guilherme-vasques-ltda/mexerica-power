import { expect, test } from 'bun:test'

import { toolResult } from '@/lib/mcp/protocol'

import { personalMemoryOnly } from './memory'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  teamId: 'team',
  userId: 'owner',
  sessionId: 'berga',
  locale: 'pt-BR',
} as PreviewToolContext
const saved: unknown[] = []
const all = {
  definitions: ['save_memory', 'memory_get', 'memory_delete', 'team_playbook'].map((name) => ({
    name,
    description: name,
  })),
  handlers: () => ({
    save_memory: (args: Record<string, unknown>) => {
      saved.push(args)

      return Promise.resolve(toolResult({ ok: true }))
    },
    memory_get: () => Promise.resolve(toolResult({ items: [] })),
    memory_delete: () => Promise.resolve(toolResult({ ok: true })),
  }),
}

test('Berga gets only reading and saving its person’s own memories', async () => {
  const module = personalMemoryOnly(all)

  expect(module.definitions.map((d) => (d as { name: string }).name)).toEqual([
    'save_memory',
    'memory_get',
  ])
  expect((module.definitions[0] as { description: string }).description).toContain('"personal"')
  const handlers = module.handlers(ctx)

  expect(Object.keys(handlers).sort((a, b) => a.localeCompare(b))).toEqual([
    'memory_get',
    'save_memory',
  ])
  expect(
    (await handlers.save_memory?.({ scope: 'personal', text: 'Gosta de café' }))?.isError,
  ).toBeUndefined()
  expect((await handlers.save_memory?.({ scope: 'team', text: 'x' }))?.isError).toBe(true)
  expect((await handlers.save_memory?.({ text: 'x' }))?.isError).toBe(true)
  expect(saved).toEqual([{ scope: 'personal', text: 'Gosta de café' }])
})

test('no memory provider, no memory tools', () => {
  const module = personalMemoryOnly({ definitions: [], handlers: () => ({}) })

  expect(module.definitions).toEqual([])
  expect(module.handlers(ctx)).toEqual({})
})
