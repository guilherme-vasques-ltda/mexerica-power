import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Item } from './types'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

// The row's surface, drawn exactly when its row is.
const drawn: string[] = []

mock.module('./SessionRowSurface', () => ({
  SessionRowSurface: ({ item, children }: { item: Item; children: ReactNode }) => {
    drawn.push(item.key)

    return children
  },
}))

const { createRoot } = await import('react-dom/client')
const { nestItems } = await import('./nest-items')
const { SidebarSectionRow } = await import('./SidebarSectionRow')

const noop = () => {}
const scope = { kind: 'team', teamId: 'team' } as const
const chat = (id: string, preview: string): Item => ({
  key: `agent-session:${id}`,
  label: id,
  enabled: true,
  preview,
})

test('a chat whose preview changes is drawn again without the chats around it', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const show = (items: Item[]) =>
    act(async () =>
      root.render(
        nestItems(items).map(({ item, trail, hasChildren, hidden }) => (
          <SidebarSectionRow
            key={item.key}
            item={item}
            trail={trail}
            hasChildren={hasChildren}
            hidden={hidden}
            sectionTitle="Chats"
            scope={scope}
            active=""
            teamView
            newChatActive={false}
            archiving={false}
            favorited={false}
            canFavoriteItem={false}
            folded={false}
            onToggleFavorite={noop}
            onToggleGroup={noop}
            onItemMenu={noop}
            onSelect={noop}
          />
        )),
      ),
    )
  const others = [chat('b', 'idle'), chat('c', 'idle')]

  await show([chat('a', 'idle'), ...others])
  drawn.length = 0
  await show([chat('a', 'typing'), ...others])
  assert.deepEqual([...new Set(drawn)], ['agent-session:a'])
  await act(async () => root.unmount())
})
