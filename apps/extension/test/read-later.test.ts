// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { maySummarizePage, savedPageId } from '../../../packages/personal-areas/src/saved-page'
import { MexericaApiError } from '../src/api/mexerica-client'
import { captureLink, mountReadLater, saveLink } from '../src/mexerica/read-later'

import type { NotesOperation } from '../../../packages/personal-areas/src/notes'
import type { MexericaClient } from '../src/api/mexerica-client'

class ElementFixture extends EventTarget {
  hidden = false
  disabled = false
  isConnected = true
  textContent = ''
  onclick: (() => unknown) | null = null
  children = new Map<string, ElementFixture>()

  querySelector(selector: string) {
    return this.children.get(selector)
  }

  focus() {}

  click() {
    if (this.disabled || this.hidden) return
    this.dispatchEvent(new Event('click'))
    void this.onclick?.()
  }
}

async function until(check: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return
    await Bun.sleep(5)
  }
  throw new Error('The save page control did not settle')
}

test('capture normalizes the browser address, and keeps a distinct query or fragment distinct', async () => {
  const page = captureLink({
    url: 'https://WWW.EXAMPLE.ORG:443/guia?q=um#artigo',
    title: '  Um\n guia ',
  })!

  expect(page.title).toBe('Um guia')
  expect(page.url.href).toBe('https://www.example.org/guia?q=um#artigo')
  const id = await savedPageId(page.url)

  expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u)
  expect(await savedPageId(new URL(page.url.href))).toBe(id)
  expect(await savedPageId(new URL('https://www.example.org/guia?q=dois#artigo'))).not.toBe(id)
  expect(await savedPageId(new URL('https://www.example.org/guia?q=um#outra'))).not.toBe(id)
})

test.each([
  'chrome://settings',
  'file:///tmp/reference',
  'https://user:password@example.org',
  'https://example.org/#access_token=secret',
  'https://example.org/#login?token=secret',
  'https://example.org/?X-Amz-Signature=secret',
])('does not capture %s', (url) => {
  expect(captureLink({ url })).toBeNull()
})

test('an incognito tab is never captured and internal addresses cannot prepare summaries', () => {
  expect(captureLink({ url: 'https://www.example.org', incognito: true })).toBeNull()
  for (const address of [
    'http://www.example.org',
    'https://127.0.0.1',
    'https://[::1]',
    'https://work.local.',
    'https://company',
  ])
    expect(maySummarizePage(new URL(address))).toBe(false)
  expect(maySummarizePage(new URL('https://www.example.org'))).toBe(true)
})

test('concurrent captures target one note and a repeated capture respects edits', async () => {
  const apply: NotesOperation[] = []
  const target: string[][] = []
  let body = ''
  const client = {
    applyPersonalNote: async (team: string, user: string, op: NotesOperation) => {
      target.push([team, user])
      apply.push(op)
      if (body) throw new MexericaApiError(409, 'Exists', 'personal_notes_conflict')
      if (op.kind === 'note.create') body = op.fields.body
    },
    readPersonalNote: async () => ({ body }),
  } as unknown as MexericaClient
  const context = { client, teamId: 'team-a', userId: 'account-a' }
  const page = captureLink({ url: 'https://www.example.org', title: 'Exemplo' })!

  expect(
    (
      await Promise.all([saveLink(context, page, () => true), saveLink(context, page, () => true)])
    ).sort(),
  ).toEqual(['existing', 'saved'])
  expect(apply[0]?.id).toBe(apply[1]?.id)
  expect(apply[0]?.opId).not.toBe(apply[1]?.opId)
  expect(target).toEqual([
    ['team-a', 'account-a'],
    ['team-a', 'account-a'],
  ])
  body = 'Edited: URL removed'
  await expect(saveLink(context, page, () => true)).rejects.toThrow('Exists')
  expect(body).toBe('Edited: URL removed')
  expect(await saveLink(context, page, () => false)).toBeUndefined()
  expect(apply).toHaveLength(3)
})

test('the mounted button ignores a second click and prepares a draft only on request', async () => {
  const root = new ElementFixture()
  const button = new ElementFixture()
  const row = new ElementFixture()
  const status = new ElementFixture()
  const summary = new ElementFixture()
  const close = new ElementFixture()
  const prepared: string[] = []
  const writes: NotesOperation[] = []
  const waitingTab = Promise.withResolvers<{ url: string }>()
  const client = {
    personalNotesAvailable: async () => true,
    applyPersonalNote: async (_team: string, _user: string, operation: NotesOperation) => {
      writes.push(operation)
    },
  } as unknown as MexericaClient
  let userId = 'first'
  let tab = waitingTab

  root.children.set('#btn-save-page', button)
  root.children.set('#save-page-feedback', row)
  row.children.set('[role=status]', status)
  row.children.set('#btn-summary-draft', summary)
  row.children.set('#btn-close-save-page', close)
  const refresh = mountReadLater({
    root: root as unknown as ParentNode,
    context: () => ({ client, userId, teamId: 'team' }),
    tab: () => tab.promise,
    summaryAvailable: () => true,
    prepareSummary: async (draft, current) => {
      if (!current()) return false
      prepared.push(draft)

      return true
    },
  })

  refresh()
  await until(() => !button.hidden)
  button.click()
  button.click()
  waitingTab.resolve({ url: 'https://public.example.org/guide' })
  await until(() => !button.disabled)
  expect(writes).toHaveLength(1)
  expect(status.textContent).toBe('Link guardado nas Notas.')
  expect(prepared).toEqual([])
  summary.click()
  await until(() => row.hidden)
  expect(prepared).toEqual([expect.stringContaining('https://public.example.org/guide')])
  expect(writes).toHaveLength(1)

  tab = Promise.withResolvers()
  button.click()
  userId = 'second'
  refresh()
  tab.resolve({ url: 'https://public.example.org/old-account' })
  await until(() => !button.hidden && !button.disabled)
  expect(row.hidden).toBe(true)
  expect(writes).toHaveLength(1)
})
