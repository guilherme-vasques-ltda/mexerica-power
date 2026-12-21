import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const calls: unknown[][] = []
const rows = [
  {
    id: '1',
    serverKind: 'external',
    serverId: 'srv1',
    serverLabel: 'Billing',
    toolName: 'mcp__billing__list_invoices',
    sessionId: 's1',
    startedAt: new Date().toISOString(),
    status: 'ok',
    durationMs: 1500,
    argCount: 2,
    argBytes: 40,
  },
  {
    id: '2',
    serverKind: 'external',
    serverId: 'gone',
    serverLabel: null,
    toolName: 'external',
    sessionId: 's1',
    startedAt: new Date().toISOString(),
    status: 'failed',
    errorClass: 'timeout',
  },
]

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  writable: true,
  value: Object.assign(dom, {
    api: {
      mexericaMcpCalls: async (...args: unknown[]) => {
        calls.push(args)

        return { ok: true, value: { calls: rows, nextCursor: null } }
      },
      mexericaMcpCallsSummary: async () => ({
        ok: true,
        value: { total: 2, failed: 1, avgDurationMs: 1500 },
      }),
    },
  }),
})

mock.module('../../components/Table', () => ({
  Table: ({
    rows,
    columns,
  }: {
    rows: { id: string }[]
    columns: { key: string; render?: (row: never) => unknown }[]
  }) =>
    createElement(
      'div',
      null,
      rows.map((row) =>
        createElement(
          'div',
          { key: row.id },
          columns.map((column) =>
            createElement('span', { key: column.key }, column.render?.(row as never) as never),
          ),
        ),
      ),
    ),
}))

const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { McpCallsTab } = await import('./McpCallsTab')

test('lists calls with readable names, a summary, absent values as a dash and no raw mcp__ name', async () => {
  const container = dom.document.createElement('div')
  const seen: { id: string; label: string }[][] = []

  dom.document.body.append(container)
  await act(async () => {
    createRoot(container as unknown as HTMLElement).render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(McpCallsTab, {
          teamId: 'team1',
          range: '7d',
          serverId: '',
          failuresOnly: false,
          needle: '',
          onServers: (servers) => seen.push(servers),
        }),
      ),
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const text = container.textContent ?? ''

  expect(text).toContain('List invoices')
  expect(text).toContain('External tool')
  expect(text).toContain('External server')
  expect(text).not.toContain('external')
  expect(text).not.toContain('mcp__')
  expect(text).toContain('Timed out')
  expect(text).toContain('1.5 s')
  expect(text).toContain('—')
  expect(container.querySelector('[data-testid="mcp-calls-summary"]')?.textContent).toContain(
    '1 failed',
  )
  expect(seen.at(-1)).toEqual([
    { id: 'srv1', label: 'Billing' },
    { id: 'gone', label: 'External server' },
  ])
  expect(calls[0]![0]).toBe('team1')
})
