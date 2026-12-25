import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { Item } from './types'
import type { ReactNode } from 'react'

const contents = ({ children }: { children: ReactNode }) => children

mock.module('@base-ui/react/preview-card', () => ({
  PreviewCard: {
    Root: contents,
    Trigger: () => null,
    Portal: contents,
    Positioner: contents,
    Popup: contents,
  },
}))
mock.module('./BotPinFace', () => ({ BotPinFace: () => null }))

const { BotPinPreview } = await import('./BotPinPreview')

test('the card shows the latest message or empty state and the highest status', () => {
  function render(item: Partial<Item>) {
    return renderToStaticMarkup(
      createElement(BotPinPreview, {
        bot: { key: 'agent-session:example', label: 'Example', enabled: true, ...item },
        open: true,
        trigger: createElement('button'),
        onOpenChange: () => {},
      }),
    )
  }

  assert.match(render({ dot: 'waiting', failed: true }), /No messages yet.*Needs your input/)
  assert.match(
    render({ preview: 'Attachment', time: '11:40', failed: true }),
    /11:40.*Attachment.*Failed/,
  )
  assert.match(render({ foldedIndicator: 'turn' }), /Working/)
  assert.match(render({ foldedIndicator: 'background' }), /Working/)
  assert.doesNotMatch(render({ foldedIndicator: 'none' }), /Working|Failed|Needs your input/)
})
