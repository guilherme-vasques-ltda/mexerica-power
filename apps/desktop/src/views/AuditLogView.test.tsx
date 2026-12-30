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
Object.assign(dom, { api: { mexericaMcpCallsAvailable: async () => true } })

let retentionDays: number | undefined

mock.module('../components/agent/JournalPanel', () => ({ JournalSidePanel: () => null }))
mock.module('./audit/AuditConversationsTable', () => ({ AuditConversationsTable: () => null }))
mock.module('./audit/AuditEventsStream', () => ({ AuditEventsStream: () => null }))
mock.module('./audit/McpCallsTab', () => ({ McpCallsTab: () => null }))
mock.module('./audit/useAuditLogData', () => ({
  useAuditLogData: () => ({ conversationRows: [], eventRows: [], retentionDays }),
}))

const { createRoot } = await import('react-dom/client')
const { AuditLogView } = await import('./AuditLogView')

async function shown(days: number | undefined, tab?: string) {
  retentionDays = days
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () => root.render(createElement(AuditLogView, { teamId: 't', refreshKey: 0 })))
  if (tab)
    await act(async () =>
      [...host.querySelectorAll('button')].find(({ textContent }) => textContent === tab)!.click(),
    )
  const text = host.textContent ?? ''

  await act(async () => root.unmount())

  return text.includes('in the last 30 days. Older records are deleted automatically.')
}

test('says how far back the audit log goes, only where and when the server deletes', async () => {
  expect(await shown(30)).toBe(true)
  expect(await shown(30, 'All events')).toBe(true)
  expect(await shown(30, 'MCP calls')).toBe(false)
  expect(await shown(undefined)).toBe(false)
})
