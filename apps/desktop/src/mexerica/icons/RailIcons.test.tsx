import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { BotsIcon, InboxIcon, StatsIcon, TasksIcon } from './RailIcons'

test('every rail icon is decorative and keeps the class it is given', () => {
  for (const Icon of [BotsIcon, TasksIcon, InboxIcon, StatsIcon]) {
    const html = renderToStaticMarkup(createElement(Icon, { className: 'size-4' }))

    assert.match(html, /^<svg aria-hidden="true"/)
    assert.match(html, /class="size-4"/)
    assert.doesNotMatch(html, /#[0-9a-f]{3,6}\b/i, 'a cut-out painted a colour instead of a hole')
  }
})

test('two icons on one screen cut their holes with masks of their own', () => {
  const html = renderToStaticMarkup(
    createElement(Fragment, null, createElement(BotsIcon), createElement(BotsIcon)),
  )
  const ids = [...html.matchAll(/<mask id="([^"]+)"/g)].map((match) => match[1])
  const used = [...html.matchAll(/mask="url\(#([^)]+)\)"/g)].map((match) => match[1])

  assert.equal(ids.length, 2)
  assert.notEqual(ids[0], ids[1])
  assert.deepEqual(used, ids)
})
