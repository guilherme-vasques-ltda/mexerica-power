import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { Item } from './types'

mock.module('./SessionRowSurface', () => ({
  SessionRowSurface: ({ children }: { children: React.ReactNode }) => children,
}))

const { SidebarSectionRow } = await import('./SidebarSectionRow')
const ignore = () => {}
const row = (key: string): Item => ({ key, label: key, enabled: true })

test('a folded project shows the failed child even if the working child comes first', () => {
  const working: Item = {
    ...row('working'),
    foldedIndicator: 'turn',
    foldedStatus: 'Working child',
  }
  const failed: Item = { ...row('failed'), foldedIndicator: 'error', foldedStatus: 'Failed child' }

  for (const hidden of [[working, failed], [failed, working], []]) {
    const html = renderToStaticMarkup(
      createElement(SidebarSectionRow, {
        item: { ...row('project'), project: true },
        trail: [],
        hasChildren: true,
        hidden,
        sectionTitle: 'Tasks',
        scope: { kind: 'team', teamId: 'team' },
        active: '',
        teamView: true,
        newChatActive: false,
        archiving: false,
        favorited: false,
        canFavoriteItem: false,
        folded: hidden.length > 0,
        onToggleFavorite: ignore,
        onToggleGroup: ignore,
        onItemMenu: ignore,
        onSelect: ignore,
      }),
    )

    assert.doesNotMatch(html, /Working child/)
    if (hidden.length) assert.match(html, /Failed child/)
    else assert.doesNotMatch(html, /Failed child/)
  }
})
