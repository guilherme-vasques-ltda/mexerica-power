// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { renderToStaticMarkup } from 'react-dom/server'

import { ChatProviderRail } from './ChatProviderRail'

test('the provider rail labels each icon and marks only the active filter', () => {
  const { document } = new Window()

  document.body.innerHTML = renderToStaticMarkup(
    <ChatProviderRail
      providers={['OpenAI', 'Anthropic', 'Acme']}
      selected="Anthropic"
      onSelect={() => {}}
    />,
  )
  const buttons = [...document.querySelectorAll('[role="group"] button')]

  assert.deepEqual(
    buttons.map((button) => [
      button.getAttribute('aria-label'),
      button.getAttribute('aria-pressed'),
    ]),
    [
      ['All providers', 'false'],
      ['OpenAI', 'false'],
      ['Anthropic', 'true'],
      ['Acme', 'false'],
    ],
  )
  assert.ok(buttons.slice(0, 3).every((button) => button.querySelector('svg[aria-hidden="true"]')))
  assert.equal(buttons[3]?.querySelector('[aria-hidden="true"]')?.textContent, 'Ac')
})

test('a provider with a Connect your AI card shows that card’s logo, never its letters', () => {
  const { document } = new Window()

  document.body.innerHTML = renderToStaticMarkup(
    <ChatProviderRail
      providers={['Groq', 'Z.ai', 'Maritaca AI']}
      selected={null}
      onSelect={() => {}}
    />,
  )
  const sources = [...document.querySelectorAll('[role="group"] button')]
    .slice(1)
    .map((button) => button.querySelector('img')?.getAttribute('src') ?? '')

  assert.equal(sources.length, 3)
  assert.match(sources[0], /groq\.svg/)
  assert.match(sources[1], /zai\.svg/)
  assert.match(sources[2], /maritaca\.svg/)
})
