import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveInput } from './contract'

const dom = new Window()
const created: DriveInput[] = []
const opened: string[] = []
let available = false

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('./useDriveEnabled', () => ({ useDriveEnabled: () => available }))
mock.module('./client', () => ({
  createDocument: async (team: string, input: DriveInput) => {
    assert.equal(team, 'team')
    created.push(input)

    return { id: 'doc' }
  },
}))
mock.module('./open', () => ({
  openDriveDocument: (team: string, id: string) => opened.push(`${team}/${id}`),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => assert.fail('save failed') },
}))

test('saving Markdown from a chat creates a personal document once and reopens it', async () => {
  const { createRoot } = await import('react-dom/client')
  const { SaveArtifact } = await import('./SaveArtifact')
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const render = () =>
    act(async () =>
      root.render(
        <SaveArtifact
          source="session/artifact/v1"
          teamId="team"
          title={'Title\nDraft'}
          content="# Body"
        />,
      ),
    )

  await render()
  assert.equal(container.querySelector('button'), null)
  available = true
  await render()
  const button = container.querySelector('button')

  assert.ok(button)
  await act(async () => button.click())
  assert.equal(button.textContent, 'Open in Drive')
  await act(async () => button.click())
  // The virtualized chat removes and later remounts the card.
  await act(async () => root.render(null))
  await render()
  assert.equal(container.querySelector('button')?.textContent, 'Open in Drive')
  await act(async () => container.querySelector('button')!.click())
  assert.deepEqual(created, [
    { title: 'Title Draft', content: '# Body', scope: 'personal', folder: '', template: false },
  ])
  assert.deepEqual(opened, ['team/doc', 'team/doc', 'team/doc'])
  await act(async () => root.unmount())
})
