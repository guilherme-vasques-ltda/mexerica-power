import assert from 'node:assert/strict'
import test from 'node:test'

import { canvasAtSend, registerCanvas } from './activeCanvas.ts'
import { mapEdits } from './architecture/mapEdits.ts'
import { playTarget } from './design/canvas/playTarget.ts'
import { mapStart, screenStart } from './views/visualExamples.ts'

import type { DesignFrame } from './design/schema.ts'

test('capture once before upload, keep team and active tab isolated', () => {
  const release = registerCanvas('team', { kind: 'map', diagramId: 'one', viewId: 'flow' })
  const request = canvasAtSend('team')

  assert.equal(canvasAtSend('other'), undefined)
  const close = registerCanvas('team', {
    kind: 'design',
    designId: 'two',
    pageId: 'page',
    selectedFrameIds: ['abc'],
  })

  release()
  assert.equal(JSON.parse(request!).diagramId, 'one')
  assert.deepEqual(JSON.parse(canvasAtSend('team')!).selectedFrameIds, ['abc'])
  close()
  assert.equal(canvasAtSend('team'), undefined)
})
test('example maps send only the edited step', () => {
  const before = {
    ...mapStart(true),
    id: 'd',
    teamId: 't',
    name: 'Orders',
    updatedAt: '',
    createdAt: '',
  }
  const nodes = before.nodes.map((n, i) => (i === 1 ? { ...n, owner: 'Maria' } : n))

  assert.deepEqual(mapEdits(before, { ...before, nodes }), [
    { type: 'upsertNodes', nodes: [nodes[1]] },
  ])
  assert.equal(before.nodes[1].owner, undefined)
  assert.deepEqual(mapEdits(before, { ...before }), [])
  assert.equal(mapStart(false).nodes.length, 0)
})
test('both pickup paths reach confirmation and can restart', () => {
  const page = screenStart(true)[0]!
  const frames = page.objects as DesignFrame[]
  const paths = Object.fromEntries(
    frames.map((frame) => [
      frame.id,
      Array.from(frame.html.matchAll(/data-goto="([^"]+)"/g), ([, goto]) =>
        playTarget(
          { goto, text: '', clickable: true, declared: true },
          page.links.filter((l) => l.source === frame.id),
          frames,
        ),
      ),
    ]),
  )

  assert.deepEqual(paths, {
    order: ['done', 'unavailable'],
    unavailable: ['alternate'],
    alternate: ['done'],
    done: ['order'],
  })
})
