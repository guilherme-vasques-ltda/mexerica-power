// A tab recording, or starting to, when a Vault setup window opens (MEP-804): the real recorder
// ends at once, its debugger detached and no listener left, and no new recording starts.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

import {
  discardRecording,
  startRecording,
  stopRecording,
} from '../../main/local-runtime/browser-recording.ts'

import { captureHeld, holdCapture, onHold } from './capture-guard.ts'

import type { RecordedTab } from '../../main/local-runtime/browser-recording.ts'

/** A tab whose debugger answers each command when the test says so. */
function tab() {
  const waiting: (() => void)[] = []
  const debug = Object.assign(new EventEmitter(), {
    attached: false,
    attach() {
      if (debug.attached) throw new Error('already attached')
      debug.attached = true
    },
    detach() {
      debug.attached = false
    },
    isAttached: () => debug.attached,
    sendCommand: () => new Promise<unknown>((resolve) => waiting.push(() => resolve({}))),
  })
  const contents = { id: 7, debugger: debug } as unknown as RecordedTab
  const answer = () => {
    for (const reply of waiting.splice(0)) reply()
  }

  return { contents, debug, answer }
}

const listeners = (debug: EventEmitter) => debug.listenerCount('message')
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('a record_start in flight when the setup window opens never records', async () => {
  const { contents, debug, answer } = tab()
  const starting = startRecording(contents)

  assert.equal(debug.attached, true)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  answer()
  await assert.rejects(starting)
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  await assert.rejects(stopRecording(contents, { dir: '.', creator: { name: 'x', version: '1' } }))
  release()
})

test('a recording running when the setup window opens ends, video included', async () => {
  const { contents, debug, answer } = tab()
  const helper = {
    closed: false,
    evaluate: async () => '[]',
    close: () => {
      helper.closed = true
    },
  }
  const starting = startRecording(contents, async () => helper)

  for (let i = 0; i < 5; i++) {
    answer()
    await flush()
  }
  await starting
  assert.ok(listeners(debug) > 0)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  assert.equal(helper.closed, true)
  release()
})

test('no recording starts while the setup window is open', async () => {
  const { contents, debug } = tab()
  const release = holdCapture()

  assert.equal(captureHeld(), true)
  await assert.rejects(startRecording(contents))
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  release()
})

test('a record_stop in flight when the setup window opens is cut short, writing nothing', async () => {
  const { contents, debug, answer } = tab()
  const dir = join(mkdtempSync(join(tmpdir(), 'hold-')), 'har')
  const starting = startRecording(contents)

  answer()
  await starting
  // A finished response: record_stop waits for its body before it writes the HAR.
  debug.emit('message', {}, 'Network.requestWillBeSent', {
    requestId: 'r1',
    timestamp: 1,
    wallTime: 1,
    request: { url: 'https://a.example/', method: 'GET', headers: {} },
  })
  debug.emit('message', {}, 'Network.loadingFinished', {
    requestId: 'r1',
    timestamp: 2,
    encodedDataLength: 10,
  })
  const stopping = stopRecording(contents, { dir, creator: { name: 'x', version: '1' } })

  await flush()
  assert.equal(debug.attached, true)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  answer()
  await assert.rejects(stopping)
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  assert.ok(!existsSync(dir) || readdirSync(dir).length === 0)
  release()
})

test('a destroyed tab that throws while it is cleaned never leaves the hold stuck', async () => {
  const broken = tab()
  const fine = tab()

  for (const each of [broken, fine]) {
    const starting = startRecording(each.contents)

    each.answer()
    await starting
  }
  // The destroyed tab's debugger throws at everything.
  Object.assign(broken.debug, {
    off: () => {
      throw new Error('Object has been destroyed')
    },
    isAttached: () => {
      throw new Error('Object has been destroyed')
    },
    detach: () => {
      throw new Error('Object has been destroyed')
    },
  })
  onHold(() => {
    throw new Error('another cleanup that fails')
  })
  let release: (() => void) | undefined

  assert.doesNotThrow(() => {
    release = holdCapture()
  })
  assert.equal(captureHeld(), true)
  // The other tab was still cleaned.
  assert.equal(fine.debug.attached, false)
  assert.equal(listeners(fine.debug), 0)
  release?.()
  assert.equal(captureHeld(), false)
  // A new recording of that tab may start once the window is gone.
  const again = tab()
  const starting = startRecording(again.contents)

  again.answer()
  await starting
  assert.equal(again.debug.attached, true)
})

test('a record_stop that fails lets the debugger go, so the tab can record again', async () => {
  const { contents, debug, answer } = tab()
  const starting = startRecording(contents)

  answer()
  await starting
  // Its folder cannot be made: a file stands where it would go.
  const blocked = join(mkdtempSync(join(tmpdir(), 'hold-')), 'file')

  writeFileSync(blocked, '')
  await assert.rejects(
    stopRecording(contents, { dir: join(blocked, 'har'), creator: { name: 'x', version: '1' } }),
  )
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  const again = startRecording(contents)

  answer()
  await again
  assert.equal(debug.attached, true)
})

test('an old record_start that resumes after the hold never touches a new recording of the tab', async () => {
  const { contents, debug, answer } = tab()

  type Helper = { evaluate: () => Promise<unknown>; close: () => void }
  const opening: ((helper: Helper) => void)[] = []
  const helperOpened = new Promise<Helper>((resolve) => opening.push(resolve))
  const old = startRecording(contents, () => helperOpened).then(
    () => null,
    (error: unknown) => error,
  )

  answer()
  await flush()
  holdCapture()()
  const fresh = startRecording(contents)

  answer()
  await fresh
  assert.equal(debug.attached, true)
  assert.equal(listeners(debug), 1)
  let closed = 0

  opening[0]?.({
    evaluate: async () => '',
    close: () => {
      closed += 1
    },
  })
  for (let i = 0; i < 5; i++) {
    answer()
    await flush()
  }
  assert.ok((await old) instanceof Error)
  assert.ok(closed >= 1)
  // The new recording still holds the debugger, alone, and stops as usual.
  assert.equal(debug.attached, true)
  assert.equal(listeners(debug), 1)
  const dir = mkdtempSync(join(tmpdir(), 'hold-'))
  const stopped = await stopRecording(contents, { dir, creator: { name: 'x', version: '1' } })

  assert.ok(existsSync(stopped.file))
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
})

test('a tab destroyed while it records is not kept alive by the recorder', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  const gone = await (async () => {
    const { contents, answer } = tab()
    const starting = startRecording(contents)

    answer()
    await starting

    return new WeakRef(contents)
  })()

  for (let i = 0; i < 10 && gone.deref(); i++) {
    await flush()
    gc()
  }
  assert.equal(gone.deref(), undefined)
  // A setup window opening later finds nothing left to end.
  holdCapture()()
})

test('a tab destroyed while it records video lets its helper, timer and tab go at once', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  let closed = 0
  const gone = await (async () => {
    const { contents, debug, answer } = tab()

    Object.assign(contents, {
      capturePage: async () => ({ isEmpty: () => true, toJPEG: () => Buffer.alloc(0) }),
    })
    const helper = {
      evaluate: async () => '',
      close: () => {
        closed += 1
      },
    }
    const starting = startRecording(contents, async () => helper)

    for (let i = 0; i < 5; i++) {
      answer()
      await flush()
    }
    await starting
    assert.equal(listeners(debug), 2)
    discardRecording(contents)
    assert.equal(closed, 1)
    assert.equal(listeners(debug), 0)
    assert.equal(debug.attached, false)
    // Gone already: a second discard does nothing.
    discardRecording(contents)
    assert.equal(closed, 1)

    return new WeakRef(contents)
  })()

  // No timer, helper or listener keeps it: collected without waiting for the video's expiry.
  for (let i = 0; i < 10 && gone.deref(); i++) {
    await flush()
    gc()
  }
  assert.equal(gone.deref(), undefined)
})

test('a tab whose wrapper is gone before destroyed still lets its video, timer and listeners go', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  let closed = 0
  let cleared = 0
  const gone = await (async () => {
    const { contents: live, debug, answer } = tab()
    let destroyed = false
    const destroyedError = () => new Error('Object has been destroyed')
    // As Electron does: the WebContents and its debugger's native side throw once destroyed.
    const contents = {
      id: live.id,
      get debugger() {
        if (destroyed) throw destroyedError()

        return live.debugger
      },
      capturePage: async () => ({ isEmpty: () => true, toJPEG: () => Buffer.alloc(0) }),
    } as RecordedTab
    const native = { isAttached: debug.isAttached, detach: debug.detach.bind(debug) }

    Object.assign(debug, {
      isAttached: () => {
        if (destroyed) throw destroyedError()

        return native.isAttached()
      },
      detach: () => {
        if (destroyed) throw destroyedError()
        native.detach()
      },
    })
    const helper = {
      evaluate: async () => '',
      close: () => {
        closed += 1
      },
    }
    const starting = startRecording(contents, async () => helper)

    for (let i = 0; i < 5; i++) {
      answer()
      await flush()
    }
    await starting
    assert.equal(listeners(debug), 2)
    destroyed = true
    const clear = globalThis.clearTimeout

    globalThis.clearTimeout = ((timer?: Parameters<typeof clear>[0]) => {
      cleared += 1
      clear(timer)
    }) as typeof clear
    try {
      discardRecording(contents)
    } finally {
      globalThis.clearTimeout = clear
    }
    assert.equal(closed, 1)
    assert.ok(cleared >= 1)
    assert.equal(listeners(debug), 0)
    discardRecording(contents)
    assert.equal(closed, 1)

    return new WeakRef(contents)
  })()

  for (let i = 0; i < 10 && gone.deref(); i++) {
    await flush()
    gc()
  }
  assert.equal(gone.deref(), undefined)
})
