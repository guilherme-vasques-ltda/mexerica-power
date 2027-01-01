import assert from 'node:assert/strict'

import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { PiMoveAction } from './PiMove'
import { words } from './piMoveWords'

import type { EngineMove } from '../../../shared/mexerica/pi-connections'

const render = (move: EngineMove, disabled = false) =>
  renderToStaticMarkup(
    <PiMoveAction move={move} disabled={disabled} onMove={async () => assert.fail()} />,
  )

test('each direction is one action, and nothing moves before the person confirms', () => {
  expect(render({ to: 'pi', ready: true, ownKey: true })).toContain('Switch to Pi')
  expect(render({ to: 'engine', ready: true })).toContain('Go back to the built-in AI')
  expect(render({ to: 'pi', ready: true })).not.toMatch(/disabled=""/u)
})

test('a way back that cannot be taken now stays in sight and says what to check', () => {
  const html = render({ to: 'engine', ready: false })

  expect(html).toMatch(/disabled=""/u)
  expect(html).toContain('Check that the computer is on and the AI is connected.')
  expect(render({ to: 'pi', ready: true }, true)).toMatch(/disabled=""/u)
})

test('a return that stopped halfway is offered as what is left of it', () => {
  const html = render({ to: 'engine', ready: true, unfinished: true })

  expect(html).toContain('Finish going back')
  expect(words({ to: 'engine', ready: true, unfinished: true }, true).description).toContain(
    'some of its topics stayed on Pi',
  )
})

test('before moving, the person reads where the key is kept and where to turn search on', () => {
  const told = (move: Partial<EngineMove>, research = true) =>
    words({ to: 'pi', ready: true, ...move }, research).description

  expect(told({ ownKey: true })).toContain('kept in a file on that computer')
  expect(told({ ownKey: true })).not.toContain('web search')
  expect(told({ ownKey: true, publicSearch: true })).toContain('Settings > Web research')
  expect(told({ ownKey: true, publicSearch: true }, false)).toContain('the server administrator')
  expect(told({ ownKey: true, publicSearch: true }, false)).not.toContain('Settings >')
  expect(told({})).not.toContain('key')
})
