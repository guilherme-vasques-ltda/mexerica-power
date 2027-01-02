import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const file = (key: string, warnings: string[] = [], stale = false) => ({
  key,
  kind: 'changed',
  before: 'a\n',
  after: 'b\n',
  shown: `shown:${key}`,
  original: `original:${key}`,
  stale,
  warnings,
})
const asked: Record<string, unknown>[] = []
let requests: unknown[] = []
let saved: unknown[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, op: { kind: string }) => {
      asked.push(op)
      if (op.kind === 'projectWrites') return { ok: true, value: requests }
      if (op.kind === 'projectBring') return { ok: true, value: { files: saved, folders: {} } }
      if (op.kind === 'saveProjectWrites') {
        requests = []
        saved = [{ key: 'shop/app.js', before: 'a', after: 'b', shown: 's', warnings: [] }]

        return { ok: true, value: { saved: ['shop/app.js'], dropped: [] } }
      }

      return { ok: true, value: { brought: ['shop/app.js'], kept: [] } }
    },
  },
})

const { ProjectWrites } = await import('./ProjectWrites')

const settle = () => act(() => new Promise((done) => setTimeout(done, 30)))
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === name)!
const click = async (name: string) => {
  await act(async () => button(name).click())
  await settle()
}

test('only what stays ticked is saved, and the folder waits for a second yes', async () => {
  requests = [
    {
      messageId: 'm1',
      changes: [
        file('shop/app.js'),
        file('shop/package.json', ['runs']),
        file('shop/late.js', [], true),
      ],
    },
  ]
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(ProjectWrites, {
        teamId: 'team',
        projectId: 'project',
        projectName: 'Shop',
        userId: 'me',
        talk: {
          runs: [{ messageId: 'm1', agentId: 'project', state: 'done' }],
          messages: [
            {
              id: 'r',
              replyTo: 'm1',
              userId: 'me',
              agentId: 'project',
              text: 'Lowers the fee. More.',
            },
          ],
        } as never,
      }),
    ),
  )
  await settle()
  const text = () => host.textContent

  assert.match(text(), /wants to change 3 files/u)
  assert.match(text(), /Lowers the fee\./u)
  assert.doesNotMatch(text(), /More\./u)
  assert.match(text(), /can run commands on your computer/u)
  assert.match(text(), /changed while the request was waiting/u)

  await click('Save 1 file')
  const yes = asked.find((op) => op.kind === 'saveProjectWrites')!

  assert.deepEqual(yes.chosen, [
    { key: 'shop/app.js', shown: 'shown:shop/app.js', original: 'original:shop/app.js' },
  ])
  assert.match(text(), /1 file saved in the project’s copy/u)
  assert.equal(
    asked.some((op) => op.kind === 'bringProjectFiles'),
    false,
  )

  await click('Bring into my folder')
  await click('Bring 1 file')
  assert.deepEqual(asked.find((op) => op.kind === 'bringProjectFiles')!.chosen, [
    { key: 'shop/app.js', shown: 's' },
  ])
  await act(async () => root.unmount())
})
