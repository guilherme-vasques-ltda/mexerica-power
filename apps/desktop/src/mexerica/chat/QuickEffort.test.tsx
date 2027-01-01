import assert from 'node:assert/strict'
import { test } from 'node:test'

import { renderToStaticMarkup } from 'react-dom/server'

import { QuickEffort } from './QuickEffort'

// Run with: cd apps/desktop && bun test src/mexerica/chat/QuickEffort.test.tsx

const button = (currentValue: string) =>
  renderToStaticMarkup(
    <QuickEffort
      effort={{
        id: 'effort',
        name: 'Effort',
        category: 'thought_level',
        type: 'select',
        currentValue,
        options: [
          { value: 'default', name: 'Default' },
          { value: 'high', name: 'High' },
        ],
      }}
      disabled={false}
      onSelect={() => undefined}
    />,
  ).replace(/ [a-z-]+="[^"]*"/g, '')

test('the word Effort shows once, with or without a chosen level', () => {
  assert.equal(button('default').match(/Effort/g)?.length, 1)
  assert.equal(button('high').match(/Effort/g)?.length, 1)
  assert.match(button('high'), /High/)
})
