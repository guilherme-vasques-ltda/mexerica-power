import { notifyManager } from '@tanstack/react-query'
import { afterEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ListedPage, PagesOp } from '../../../shared/mexerica/pages'
import type { DriveOperation, PublicLinkInventoryItem } from '../drive/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

mock.module('../files/use-bot-files', () => ({
  useStorageCapabilities: () => ({ driveLinkInventory: true, pages: true }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: mock(), error: mock(), success: mock() },
}))
const { queryClient } = await import('../../lib/query/client')

queryClient.setDefaultOptions({ queries: { retry: false } })
const { createRoot } = await import('react-dom/client')
const { PublicLinksButton } = await import('./PublicLinksButton')

const draft: ListedPage = {
  id: 'campaign-page',
  slug: 'festival',
  url: 'https://festival.mexerica.page/',
  visibility: 'link',
  version: 2,
  shows: 1,
  title: 'Summer festival',
  origin: null,
  expiresAt: 4_102_444_800,
  updatedAt: '2026-12-29T00:00:00Z',
  review: { status: 'pending' },
}
const direct: PublicLinkInventoryItem = {
  kind: 'document',
  item: 'document',
  name: 'Summer proposal',
  folder: 'Campaign',
  direct: true,
  via: ['Campaign'],
  id: 'link',
  url: 'https://drive.example.invalid/mexerica-storage/public/link',
}
let app: ReturnType<typeof createRoot> | undefined

function button(text: string) {
  const matches = [...document.querySelectorAll('button')].filter((el) => el.textContent === text)
  const found = matches.at(-1)

  if (!found) throw new Error(`Button not found: ${text}`)

  return found
}

async function press(text: string) {
  await act(async () => {
    button(text).click()
  })
}

async function shown(text: string) {
  for (let attempt = 0; attempt < 20 && !document.body.textContent?.includes(text); attempt++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  }
  expect(document.body.textContent).toContain(text)
}

afterEach(async () => {
  await act(async () => app?.unmount())
  queryClient.clear()
  dom.document.body.innerHTML = ''
})

test('each source can recover independently and revocation is shown after reloading', async () => {
  const node = document.createElement('div')

  document.body.append(node)
  app = createRoot(node)
  let driveError = true
  let pagesError = false
  let driveReads = 0
  let pageReads = 0
  let item = direct
  const pages = [draft, { ...draft, id: 'past', title: 'Expired page', expiresAt: 1 }]
  const writes: PagesOp[] = []

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      mexericaDrive: async (_teamId: string, op: DriveOperation) => {
        if (op.kind === 'choices') return { ok: true, value: { users: [], bots: [], groups: [] } }
        if (op.kind === 'deletePublicLink') {
          item = { ...item, id: undefined, url: undefined, direct: false }

          return { ok: true }
        }
        driveReads++

        return driveError
          ? { ok: false, status: 503, message: 'Unavailable' }
          : { ok: true, value: { items: [item] } }
      },
      mexericaPages: async (op: PagesOp) => {
        if (op.kind === 'list') {
          pageReads++
          if (pagesError) throw new Error('Pages unavailable')

          return { pages: [...pages] }
        }
        writes.push(op)
        if (op.kind === 'visibility')
          pages[0] = { ...pages[0]!, visibility: op.visibility, review: undefined }

        return null
      },
    },
  })
  await act(async () => app?.render(<PublicLinksButton teamId="team-one" userId="account-one" />))
  await press('Public links')
  await shown('Could not load Drive public links.')
  await shown('Active public links · 1')
  expect(document.body.textContent).toContain('The previous version stays public')
  expect(document.body.textContent).toContain('Expired page')
  expect(document.querySelector('[aria-label="Open Expired page"]')).toBeNull()

  driveError = false
  const readsBefore = pageReads

  await press('Retry')
  expect(pageReads).toBe(readsBefore)
  await shown('Summer proposal')
  expect(document.body.textContent).toContain('Direct public link')

  await press('Turn off link')
  await press('Turn off link')
  await shown('Public through folder')
  expect(document.body.textContent).not.toContain('Direct public link')

  await press('Make private')
  await press('Make private')
  expect(writes).toEqual([
    { kind: 'visibility', id: draft.id, version: draft.version, visibility: 'private' },
  ])
  await shown('Active public links · 0')
  expect(document.body.textContent).toContain('Summer festival')
  expect(document.querySelector('[aria-label="Open Summer festival"]')).toBeNull()

  pagesError = true
  await act(async () => queryClient.invalidateQueries({ queryKey: ['user', 'account-one'] }))
  await shown('Could not load your pages.')
  await shown('Summer proposal')

  pagesError = false
  const driveReadsBefore = driveReads

  await press('Retry')
  expect(driveReads).toBe(driveReadsBefore)
  await shown('Active public links · 0')
}, 90_000)
