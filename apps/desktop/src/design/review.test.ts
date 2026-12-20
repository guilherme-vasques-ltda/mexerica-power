// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { artifactBootstrap } from '../components/agent/artifacts/artifactSandbox.ts'
import { screenStart } from '../views/visualExamples.ts'

import { playTarget } from './canvas/playTarget.ts'
import { editableText, editScreen } from './editScreen.ts'
import { implementationRequest } from './implementation.ts'
import { approvalById, isApproved, reviewRequest, sameStep } from './review.ts'
import { reviewPaths } from './reviewPaths.ts'

import type { Diagram } from '../architecture/schema.ts'
import type { Design, DesignFrame, DesignPage, ScreenReview } from './schema.ts'
import type { HTMLElement as HappyElement } from 'happy-dom'

const dom = new Window({
  settings: { disableJavaScriptEvaluation: true, disableIframePageLoading: true },
})
const document = dom.document as unknown as Document
const page = screenStart(true)[0]
const frame = page.objects[0] as DesignFrame
const date = '2026-01-01T10:00:00.000Z'
const design: Design = {
  teamId: 'team',
  id: 'design',
  createdBy: 'sam',
  createdAt: date,
  updatedAt: date,
  pages: [page],
  name: 'Pickup',
}
const map: Diagram = {
  id: 'map',
  teamId: 'team',
  name: 'Orders',
  updatedAt: date,
  createdAt: date,
  nodes: [
    { id: 'one', label: 'Order', owner: 'Lee', position: { x: 1, y: 2 } },
    { id: 'two', label: 'Prepare', position: { x: 3, y: 4 } },
  ],
  views: [
    {
      id: 'v',
      name: 'Overview',
      edges: [{ id: 'edge', source: 'one', target: 'two', label: 'OK' }],
    },
  ],
}
const step = {
  mapId: map.id,
  viewId: 'v',
  nodeId: 'one',
  label: 'Order',
  owner: 'Lee',
  paths: [['OK', 'two', 'Prepare']],
}
const review: ScreenReview = {
  validFor: date,
  pageId: page.id,
  frameId: frame.id,
  step,
  bindingId: 'b',
  comments: [],
  approved: {
    id: 'a'.repeat(24),
    author: 'sam',
    at: date,
    version: date,
    frame,
    bindingId: 'b',
    paths: [],
  },
}

test('a change to ownership, visibility or an outcome needs review; dragging a node does not', () => {
  assert.equal(isApproved(review, date, map), true)
  assert.equal(isApproved(review, 'other', map), false)
  assert.equal(isApproved({ ...review, bindingId: 'new' }, date, map), false)
  assert.equal(isApproved(review, date), false)
  assert.equal(
    sameStep({ ...map, nodes: map.nodes.map((n) => ({ ...n, position: { x: 9, y: 9 } })) }, step),
    true,
  )
  assert.equal(
    sameStep({ ...map, nodes: map.nodes.map((n) => ({ ...n, owner: 'Kai' })) }, step),
    false,
  )
  assert.equal(sameStep({ ...map, views: [{ ...map.views[0], edges: [] }] }, step), false)
  assert.equal(
    sameStep({ ...map, views: [{ ...map.views[0], nodeStyles: { one: { hidden: true } } }] }, step),
    false,
  )
})

test('implementation carries the exact version, step and acceptance criterion without embedding HTML or comments', () => {
  const request = reviewRequest({ ...design, reviewId: 'latest' }, page.id, frame.id, {
    kind: 'check',
  })

  assert.deepEqual(request, {
    pageId: page.id,
    frameId: frame.id,
    updatedAt: date,
    reviewId: 'latest',
    action: { kind: 'check' },
  })
  const prompt = implementationRequest(
    design,
    { ...review, comments: [{ author: 'lee', at: date, version: date, text: 'Private feedback' }] },
    'May change time',
  )

  for (const part of [
    '/teams/team/architecture/map?view=v&step=one',
    `/teams/team/designs/design?approval=${'a'.repeat(24)}`,
    'May change time',
  ])
    assert.ok(prompt.includes(part))
  assert.doesNotMatch(prompt, /Private feedback|<html>/)
})

function change(html: string, index: number, text: string, target?: string) {
  const subject = { ...frame, html }
  const source: DesignPage = { ...page, objects: [subject, ...page.objects.slice(1)] }
  const fields = editableText(html, document)

  fields[index] = { ...fields[index], text, ...(target ? { target } : {}) }
  const result = editScreen(source, subject, fields, document, 'new-')

  return { html: (result.objects[0] as DesignFrame).html, links: result.links }
}

test('direct editing escapes plain text and preserves surrounding markup, scripts and repeated labels', () => {
  const raw = `<script>const text = '<p>Hello</p>'</script><!--<p>Hello</p>--><P>Hello</P><p>Hello</p>`

  assert.equal(change(raw, 0, '<img>').html, raw.replace('<P>Hello</P>', '<p>&lt;img&gt;</p>'))
  assert.equal(change(raw, 1, 'World').html, `${raw.slice(0, -12)}<p>World</p>`)
  assert.equal(editableText('<button><b>Nested</b></button>', document).length, 0)
})

test('an edit keeps button and arrow together, without moving another button’s shared arrow', () => {
  const first = page.links[0]
  const html = `<button data-goto='done'>${first.label}</button><button data-goto="done">Other</button>`
  const edited = change(html, 0, 'Continue', 'alternate')

  assert.equal(edited.links[0].target, 'alternate')
  assert.equal(edited.links[0].label, 'Continue')
  assert.match(edited.html, /data-goto="alternate">Continue/)
  assert.deepEqual(change(html, 1, 'Other', 'alternate').links[0], first)
  const done = page.objects.find((o) => o.type === 'frame' && o.id === 'done')

  assert.ok(done?.type === 'frame')
  const alias = html.replace('data-goto="done"', `data-goto="${done.title}"`)

  assert.deepEqual(change(alias, 1, 'Try later', 'alternate').links[0], first)
  const fixed = change('<button>Retry</button>', 0, 'Go', 'alternate')

  assert.equal(fixed.links.at(-1)?.target, 'alternate')
  assert.match(fixed.html, /data-goto="alternate"/)
})

test('a full pickup slot offers another time and still reaches confirmation', () => {
  const frames = page.objects.filter((o): o is DesignFrame => o.type === 'frame')
  let current = 'order'

  for (const id of ['unavailable', 'alternate', 'done', 'order']) {
    const screen = frames.find((f) => f.id === current)
    const button = editableText(screen?.html ?? '', document).find((f) => f.target === id)

    assert.ok(button)
    const next = playTarget(
      { goto: button.target, declared: true, clickable: true, text: button.text },
      page.links.filter((l) => l.source === current),
      frames,
    )

    assert.equal(next, id)
    current = id
  }
  assert.notEqual(frames[0].html, frames.find((f) => f.id === 'alternate')?.html)
})

test('an older task points only to the exact approved snapshot, never to its replacement', () => {
  const historical = { ...review.approved!, id: 'old', frame: { ...frame, html: 'Original' } }
  const current = { ...design, reviews: [{ ...review, history: [historical] }] }

  assert.equal(approvalById(current, 'old')?.frame.html, 'Original')
  assert.equal(approvalById(current, 'a'.repeat(24)), review.approved)
  assert.equal(approvalById(current, 'missing'), undefined)
})

test('typing fields do not advance a simulation and explicit hotspots still work', () => {
  const win = new Window({ settings: { enableJavaScriptEvaluation: true } })
  const reports: unknown[] = []

  win.postMessage = (data: unknown) => {
    reports.push(data)
  }
  win.document.write(
    `${artifactBootstrap(
      'c',
      'simulation',
    )}<input><label>Time</label><textarea></textarea><button>Next</button><input data-goto="done">`,
  )
  for (const field of win.document.querySelectorAll<HappyElement>(
    'input:not([data-goto]),label,textarea',
  ))
    field.click()
  assert.equal(reports.length, 0)
  win.document.querySelector('button')!.click()
  win.document.querySelector<HappyElement>('input[data-goto]')!.click()
  assert.equal(reports.length, 2)
  void win.close()
})

test('the review includes hotspots without arrows, preserves their names and flags missing screens', () => {
  const screens = page.objects.filter((o) => o.type === 'frame')
  const done = screens.find((s) => s.id === 'done')!

  assert.equal(reviewPaths(done.html, [], screens, document)[0]?.target, 'order')
  const byTitle =
    '<button data-goto="Shop &amp; pay">Go</button><button data-goto="gone">Back</button>'
  const explicit = { target: 'shop', title: 'Shop & pay', label: 'Go' }

  assert.deepEqual(
    reviewPaths(byTitle, [explicit], [{ id: 'shop', title: 'Shop & pay' }], document),
    [explicit, { target: 'gone', title: '', label: 'Back' }],
  )
})
