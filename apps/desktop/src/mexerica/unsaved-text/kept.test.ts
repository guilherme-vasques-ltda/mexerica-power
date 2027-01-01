import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import { Window } from 'happy-dom'

const dom = new Window()

Object.assign(globalThis, { window: dom, localStorage: dom.localStorage })

const { claimUnsavedText, clearUnsavedText, dropUnsavedText, keepUnsavedText, readUnsavedText } =
  await import('./kept.ts')

mock.timers.enable({ apis: ['setTimeout'] })
beforeEach(() => {
  mock.timers.runAll()
  dom.localStorage.clear()
  claimUnsavedText('ana')
})

test('text stays until it is dropped, and only while somebody is signed in', () => {
  keepUnsavedText('doc', { text: 'mine' })
  claimUnsavedText('ana')
  assert.deepEqual(readUnsavedText('doc'), { text: 'mine' })
  dropUnsavedText('doc')
  assert.equal(readUnsavedText('doc'), undefined)
  dom.localStorage.clear()
  keepUnsavedText('doc', 'nobody')
  assert.equal(dom.localStorage.length, 0)
})

test('another person signing in finds nothing', () => {
  keepUnsavedText('doc', 'mine')
  claimUnsavedText('bia')
  assert.equal(readUnsavedText('doc'), undefined)
  claimUnsavedText('ana')
  assert.equal(readUnsavedText('doc'), undefined)
})

test('signing out lets go of it, and a sign-out that fails puts it back', () => {
  dom.localStorage.setItem('other', 'stays')
  keepUnsavedText('doc', 'mine')
  const undo = clearUnsavedText()

  assert.equal(dom.localStorage.length, 1)
  undo()
  assert.equal(readUnsavedText('doc'), 'mine')
})

test('the oldest of too many goes', () => {
  const { now } = Date
  let at = 0

  Date.now = () => ++at
  try {
    for (let index = 0; index < 24; index++) keepUnsavedText(`doc${index}`, index)
    keepUnsavedText('doc0', 'again')
    keepUnsavedText('new', 'text')
  } finally {
    Date.now = now
  }
  assert.equal(readUnsavedText('doc0'), 'again')
  assert.equal(readUnsavedText('doc1'), undefined)
  assert.equal(readUnsavedText('doc2'), 2)
  assert.equal(readUnsavedText('new'), 'text')
})

test('with no room for newer text, the older one does not come back', () => {
  const storage = dom.localStorage

  keepUnsavedText('doc', 'older')
  Object.assign(globalThis, {
    localStorage: new Proxy(storage, {
      get: (target, name) =>
        name === 'setItem'
          ? () => {
              throw new Error('QuotaExceededError')
            }
          : typeof Reflect.get(target, name) === 'function'
            ? (Reflect.get(target, name) as () => unknown).bind(target)
            : Reflect.get(target, name),
    }),
  })
  try {
    keepUnsavedText('doc', 'newer')
  } finally {
    Object.assign(globalThis, { localStorage: storage })
  }
  assert.equal(readUnsavedText('doc'), undefined)
})

test('what changed goes to disk within a second, and signing out does not wait', () => {
  let writes = 0

  Object.assign(dom, {
    api: {
      mexericaFlushStorage: () => {
        writes++

        return Promise.resolve()
      },
    },
  })
  keepUnsavedText('doc', 'a')
  keepUnsavedText('doc', 'ab')
  assert.equal(writes, 0)
  mock.timers.tick(1000)
  assert.equal(writes, 1)
  dropUnsavedText('doc')
  dropUnsavedText('doc')
  mock.timers.tick(1000)
  assert.equal(writes, 2)
  clearUnsavedText()()
  assert.equal(writes, 4)
  Reflect.deleteProperty(dom, 'api')
})
