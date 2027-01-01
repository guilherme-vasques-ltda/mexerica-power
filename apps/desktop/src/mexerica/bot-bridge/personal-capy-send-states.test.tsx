import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { Captain, History } from './personal-capy-queries'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { focusManager, onlineManager, timeoutManager } = await import('@tanstack/react-query')
const polls = new Map<ReturnType<typeof setInterval>, { run: () => void; every?: number }>()

timeoutManager.setTimeoutProvider({
  setTimeout,
  clearTimeout,
  setInterval: (run, every) => {
    const timer = setInterval(run, every)

    polls.set(timer, { run, every })

    return timer
  },
  clearInterval: (timer) => {
    polls.delete(timer)
    clearInterval(timer)
  },
})
const { CapyHistory } = await import('./PersonalCapyDetails')
const { queryClient } = await import('../../lib/query/client')
const session = await import('./personal-capy-session')

const revision = 'a'.repeat(64)
const captain: Captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'working',
  description: '',
}
const other: Captain = { ...captain, id: 'jam_harbor', name: 'Harbor' }
const apiError = (code: string, reason?: string) =>
  new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'Failure', details: { reason } })}`,
  )

type Item = History['items'][number]
/** Capy as the contract describes it: one message per key, whatever happens to the answer. */
function fakeCapy() {
  const capy = {
    items: [] as Item[],
    held: [] as Item[],
    sends: [] as string[],
    reads: 0,
    accepted: new Map<string, string>(),
    loseAnswer: false,
    late: false,
    oldServer: false,
    fails: undefined as Error | undefined,
    wait: undefined as Promise<void> | undefined,
    land() {
      capy.items.push(...capy.held.splice(0))
    },
    reply() {
      capy.items.push({ id: `reply-${capy.items.length}`, source: 'assistant', text: 'All set' })
    },
    async bridge(_team: string, op: BridgeOp) {
      if (op.kind === 'capabilities') return { personalCapy: 3, capyFiles: 1 }
      if (op.kind === 'capy-history') {
        capy.reads++
        if (capy.fails) throw capy.fails
        const items = op.captain === captain.id ? capy.items : []

        return {
          captain: op.captain === captain.id ? captain : other,
          items: items.map(({ clientKey, ...item }) =>
            capy.oldServer || !clientKey ? item : { ...item, clientKey },
          ),
          cursor: null,
          beforeCursor: 'older-cursor-1',
        }
      }
      assert.equal(op.kind, 'capy-send')
      capy.sends.push(op.clientKey)
      await capy.wait
      if (capy.fails) throw capy.fails
      let id = capy.accepted.get(op.clientKey)
      const deduped = Boolean(id)

      if (!id) {
        id = `message-${capy.accepted.size}`
        capy.accepted.set(op.clientKey, id)
        ;(capy.late ? capy.held : capy.items).push({
          id,
          source: 'user',
          text: op.text,
          clientKey: op.clientKey,
        })
      }
      if (capy.loseAnswer) throw new Error('Network timeout')

      return { id, deduped }
    },
  }

  return capy
}

async function conversation(
  teamId: string,
  run: (page: {
    capy: ReturnType<typeof fakeCapy>
    text: () => string
    box: () => string
    type: (text: string) => Promise<void>
    send: () => Promise<void>
    click: (text: string, name?: string) => Promise<void>
    refresh: () => Promise<void>
    wait: () => Promise<void>
    open: (who: Captain | null) => Promise<void>
    every: () => number | undefined
  }) => Promise<void>,
) {
  const capy = fakeCapy()

  Object.assign(dom, { api: { mexericaBotBridge: capy.bridge } })
  const scope = {
    teamId,
    userId: 'user',
    epoch: 1,
    connectionVersion: session.capyConnectionState().version,
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }
  const open = async (who: Captain | null) => {
    await act(async () => {
      root.render(who && createElement(CapyHistory, { key: who.id, scope, captain: who, revision }))
    })
    await wait()
  }
  const input = () => container.querySelector('textarea')!

  try {
    await open(captain)
    await run({
      capy,
      open,
      wait,
      text: () => container.textContent,
      box: () => input().value,
      every: () => [...polls.values()].at(-1)?.every,
      type: async (text) => {
        await act(() => {
          Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
            input(),
            text,
          )
          input().dispatchEvent(new dom.Event('input', { bubbles: true }))
        })
      },
      send: async () => {
        await act(() => {
          container
            .querySelector('form')!
            .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
        })
        await wait()
      },
      click: async (label, name) => {
        const button = [...container.querySelectorAll('button')].find((item) =>
          name ? item.getAttribute('aria-label') === name : item.textContent === label,
        )

        assert(button, label)
        await act(() => button.click())
        await wait()
      },
      refresh: async () => {
        await act(async () => {
          void queryClient.invalidateQueries()
        })
        await wait()
      },
    })
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
}

const statusLine = () =>
  dom.document.querySelector('[role="status"][tabindex="-1"]') as unknown as HTMLElement
const rowAlert = () =>
  dom.document.querySelector('[data-capy-attempt] [role="alert"]')?.textContent ?? ''
const unconfirmed = /Could not confirm what happened to this message\./
const inConversation = /Your message is in the conversation\./
const later = /There is a later message in the conversation\./
const received = /Queued|Capy received your message/

test('two sends with the same words are told apart by key and receipt, never by text', () => {
  const attempt = (clientKey: string, receipt?: string) => ({
    clientKey,
    receipt,
    text: 'Same words',
    state: receipt ? ('received' as const) : ('uncertain' as const),
    sentAt: 0,
  })
  const items = [{ id: 'm1', source: 'user' as const, clientKey: 'key-1' }]

  assert.equal(session.deliveryOf(attempt('key-1'), items), 'in_conversation')
  assert.equal(session.deliveryOf(attempt('key-2'), items), 'unknown')
  assert.equal(session.deliveryOf(attempt('key-3', 'm2'), items), 'received')
  assert.equal(
    session.deliveryOf(attempt('key-1'), [{ id: 'a0', source: 'assistant' }, ...items]),
    'in_conversation',
  )
  assert.equal(
    session.deliveryOf(attempt('key-1'), [...items, { id: 'a1', source: 'assistant' }]),
    'later_reply',
  )
})

test('an answer lost after Capy accepted is confirmed by the history, without sending again', async () => {
  await conversation('team-lost', async ({ capy, type, send, refresh, text, box }) => {
    capy.loseAnswer = true
    capy.late = true
    await type('Check stock')
    await send()
    assert.match(text(), unconfirmed)
    assert.equal(box(), 'Check stock')
    capy.land()
    await refresh()
    assert.equal(box(), '')
    assert.doesNotMatch(text(), unconfirmed)
    assert.match(text(), inConversation)
    assert.equal(capy.sends.length, 1)
  })
})

test('a message that shows up late goes from received to in the conversation to a later message', async () => {
  await conversation('team-late', async ({ capy, type, send, refresh, open, text, every }) => {
    assert.equal(every(), 15_000)
    capy.late = true
    await type('Check stock')
    await send()
    assert.match(text(), /Queued/)
    assert.doesNotMatch(text(), inConversation)
    assert.equal(every(), 5000)
    await open(null)
    await open(captain)
    assert.match(text(), /Capy received your message\./)
    capy.land()
    await refresh()
    assert.match(text(), inConversation)
    assert.equal(every(), 5000)
    capy.reply()
    await refresh()
    assert.match(text(), later)
    assert.equal(every(), 15_000)
    await open(null)
    await open(captain)
    assert.doesNotMatch(text(), later)
    assert.doesNotMatch(text(), received)
  })
})

test('messages with files are still told apart by key, and one with only files counts as later', () => {
  return conversation('send-with-files', async ({ capy, type, send, refresh, text }) => {
    const file = { id: 'file_example', name: 'harvest.pdf', size: 12, type: 'application/pdf' }

    capy.loseAnswer = true
    await type('Count the crates')
    await send()
    Object.assign(capy.items[0], { files: [file] })
    await refresh()
    assert.match(statusLine().textContent, inConversation)
    capy.items.push({ id: 'files-only', source: 'assistant', text: '', files: [file] })
    await refresh()
    assert.match(text(), /harvest\.pdf/)
    assert.match(statusLine().textContent, later)
    assert.equal(capy.sends.length, 1)
  })
})

test('while a send waits, a silenced focus return leaves the 5 s reading in place', async () => {
  // Focus reaches a query only through a mounted client, as under the app's provider.
  queryClient.mount()
  const real = Date.now

  try {
    await conversation('team-quiet-focus', async ({ capy, type, send, refresh, wait, every }) => {
      const comeBack = async () => {
        await act(async () => {
          focusManager.setFocused(false)
          focusManager.setFocused(true)
        })
        await wait()
      }

      capy.late = true
      await type('Check stock')
      await send()
      await refresh()
      const read = capy.reads

      await comeBack()
      assert.equal(capy.reads, read, 'just answered: focus reads nothing')
      assert.equal(every(), 5000)
      await act(async () => [...polls.values()].at(-1)!.run())
      await wait()
      assert.equal(capy.reads, read + 1)
      Date.now = () => real() + 6000
      await comeBack()
      assert.equal(capy.reads, read + 2, 'the answer is old: focus reads')
      assert.equal(every(), 5000)
    })
  } finally {
    Date.now = real
    focusManager.setFocused(undefined)
    queryClient.unmount()
  }
})

test('fast reading stops on rate_limited, on an older page and after two minutes', async () => {
  await conversation('team-pace', async ({ capy, type, send, refresh, click, every }) => {
    await type('Check stock')
    await send()
    assert.equal(every(), 5000)
    const read = capy.reads

    await act(async () => {
      focusManager.setFocused(false)
      ;[...polls.values()].forEach((poll) => poll.run())
    })
    assert.equal(capy.reads, read, 'a hidden window does not poll')
    await act(async () => {
      focusManager.setFocused(true)
    })
    focusManager.setFocused(undefined)
    await click('Load older messages')
    assert.equal(every(), 15_000)
    await click('Latest')
    assert.equal(every(), 5000)
    const real = Date.now

    Date.now = () => real() + 120_001
    try {
      await refresh()
      assert.equal(every(), 15_000)
    } finally {
      Date.now = real
    }
    await refresh()
    assert.equal(every(), 5000)
    capy.fails = apiError('bridge_temporary', 'rate_limited')
    await refresh()
    assert.equal(every(), 15_000)
    capy.fails = undefined
    await refresh()
    assert.equal(every(), 15_000)
  })
})

test('a new question goes out while an earlier one is unconfirmed, and its retry lands once', async () => {
  await conversation('team-parallel', async ({ capy, type, send, click, refresh, text, box }) => {
    capy.loseAnswer = true
    capy.late = true
    await type('First question')
    await send()
    await type('Second question')
    assert.match(text(), /First question/)
    assert.doesNotMatch(
      dom.document.querySelector('[role="alert"]')?.textContent ?? '',
      unconfirmed,
    )
    capy.loseAnswer = false
    await send()
    assert.equal(new Set(capy.sends).size, 2)
    assert.equal(box(), '')
    assert.match(text(), /First question/)
    await click('Try again')
    assert.deepEqual(capy.sends.slice(2), [capy.sends[0]])
    assert.equal(capy.accepted.size, 2)
    assert.doesNotMatch(text(), unconfirmed)
    capy.land()
    await refresh()
    assert.equal(capy.items.filter((item) => item.text === 'First question').length, 1)
  })
})

test('changing the destination during a send keeps the attempt with its own conversation', async () => {
  await conversation('team-target', async ({ capy, type, send, open, wait, text, box }) => {
    let release = () => {}

    capy.wait = new Promise((resolve) => {
      release = resolve
    })
    capy.late = true
    await type('For Orchard')
    await send()
    await open(other)
    await act(async () => {
      release()
    })
    await wait()
    assert.doesNotMatch(text(), /For Orchard|Capy received|Queued/)
    assert.equal(box(), '')
    await open(captain)
    assert.match(text(), /Capy received your message/)
    assert.equal(capy.sends.length, 1)
  })
})

test('access revoked during a send hides the conversation and sends nothing again', async () => {
  await conversation('team-revoked', async ({ capy, type, send, wait, refresh, text }) => {
    let release = () => {}

    capy.wait = new Promise((resolve) => {
      release = resolve
    })
    await type('Check stock')
    await send()
    capy.fails = apiError('agent_unauthorized', 'no_access')
    await act(async () => {
      release()
    })
    await wait()
    await refresh()
    assert.match(text(), /No access in Capy/)
    assert.doesNotMatch(text(), /Check stock/)
    assert.equal(dom.document.querySelector('textarea'), null)
    assert.equal(capy.sends.length, 1)
  })
})

test('an older server sends no key, so a lost answer stays unconfirmed until a retry', async () => {
  await conversation('team-old-server', async ({ capy, type, send, refresh, click, text, box }) => {
    capy.oldServer = true
    capy.loseAnswer = true
    await type('Check stock')
    await send()
    await refresh()
    assert.match(text(), unconfirmed)
    assert.equal(box(), 'Check stock')
    capy.loseAnswer = false
    await send()
    assert.deepEqual(capy.sends, [capy.sends[0], capy.sends[0]])
    assert.equal(capy.accepted.size, 1)
    assert.match(text(), inConversation)
  })
})

test('an older server: dismissing rows sends nothing, stops the fast reads and keeps focus', async () => {
  await conversation('team-dismiss', async ({ capy, type, send, click, every, text, box }) => {
    capy.oldServer = true
    capy.loseAnswer = true
    capy.late = true
    await type('First question')
    await send()
    await type('Second question')
    await send()
    await type('')
    const rows = () => dom.document.querySelectorAll('[data-capy-attempt]')
    const dismiss = () => click('', 'Dismiss')

    assert.equal(rows().length, 2)
    assert.equal(every(), 5000)
    await dismiss()
    assert.equal(rows().length, 1)
    assert.doesNotMatch(text(), /First question/)
    // Never on a button that sends: a second press would post a message.
    assert.equal(dom.document.activeElement, statusLine())
    for (const button of rows()[0]!.querySelectorAll('button')) {
      await act(async () => {
        button.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, detail: 2 }) as never)
      })
    }
    assert.equal(rows().length, 1)
    assert.equal(capy.sends.length, 2)
    await dismiss()
    assert.equal(rows().length, 0)
    assert.equal(dom.document.activeElement, statusLine())
    assert.equal(every(), 15_000)
    assert.equal(box(), '')
    assert.equal(capy.sends.length, 2)
    assert.equal(capy.accepted.size, 2)
  })
})

test('the status line follows the newest send only, and a failed row retry is announced', async () => {
  await conversation('team-newest', async ({ capy, type, send, click, refresh, text }) => {
    await type('First question')
    await send()
    await refresh()
    assert.match(statusLine().textContent, inConversation)
    capy.fails = new Error('Network timeout')
    await type('Second question')
    await send()
    assert.equal(statusLine().textContent, '', 'the alert speaks for the message in the box')
    await type('Third thought')
    assert.equal(statusLine().textContent, '', 'editing announces nothing')
    let release = () => {}

    capy.wait = new Promise((resolve) => {
      release = resolve
    })
    await click('Try again')
    assert.equal(dom.document.activeElement, statusLine())
    assert.equal(statusLine().textContent, 'Sending…')
    await act(async () => {
      release()
    })
    await refresh()
    assert.equal(statusLine().textContent, '')
    assert.match(rowAlert(), unconfirmed)
    assert.doesNotMatch(text(), inConversation)
  })
})

test('the second click of a double click on Dismiss does not send the draft', async () => {
  await conversation('team-double', async ({ capy, type, send, click, wait, box }) => {
    capy.loseAnswer = true
    capy.late = true
    await type('First question')
    await send()
    await type('Unfinished draft')
    await click('', 'Dismiss')
    const button = dom.document.querySelector('form button[type="submit"]')!
    const press = async (detail: number) => {
      await act(async () => {
        button.dispatchEvent(
          new dom.MouseEvent('click', { bubbles: true, cancelable: true, detail }),
        )
      })
      await wait()
    }

    // The message box has moved up, so the second click lands on Send.
    await press(2)
    assert.equal(capy.sends.length, 1)
    assert.equal(box(), 'Unfinished draft')
    await press(0)
    assert.equal(capy.sends.length, 2)
  })
})

test('a row retry that fails after a newer send is announced by its row', async () => {
  await conversation('team-row-alert', async ({ capy, type, send, click, wait }) => {
    capy.loseAnswer = true
    capy.late = true
    await type('First question')
    await send()
    await type('Second thought')
    assert.equal(rowAlert(), '', 'moving to the list announces nothing')
    let release = () => {}

    capy.wait = new Promise((resolve) => {
      release = resolve
    })
    await click('Try again')
    capy.wait = undefined
    capy.loseAnswer = false
    await send()
    capy.fails = new Error('Network timeout')
    await act(async () => {
      release()
    })
    await wait()
    assert.match(rowAlert(), unconfirmed)
    assert.doesNotMatch(statusLine().textContent, unconfirmed)
  })
})

test('a refused read goes back to the slow pace at once', async () => {
  for (const reason of ['key_refused', 'no_access', 'connection_changed']) {
    await conversation(`team-${reason}`, async ({ capy, type, send, refresh, every }) => {
      await type('Check stock')
      await send()
      assert.equal(every(), 5000)
      capy.fails = apiError('agent_unauthorized', reason)
      await refresh()
      assert.equal(every(), 15_000, reason)
    })
  }
})

test('mount, focus, reconnect, polling and reopening never send an uncertain message', async () => {
  await conversation('team-quiet', async ({ capy, type, send, open, wait, text, box }) => {
    capy.fails = new Error('Network timeout')
    await type('Check stock')
    await send()
    assert.equal(capy.sends.length, 1)
    capy.fails = undefined
    const step = async (run: () => void) => {
      await act(async () => {
        run()
      })
      await wait()
      assert.equal(capy.sends.length, 1)
      assert.match(text(), unconfirmed)
      assert.equal(box(), 'Check stock')
    }

    await step(() => focusManager.setFocused(false))
    await step(() => focusManager.setFocused(true))
    await step(() => onlineManager.setOnline(false))
    await step(() => onlineManager.setOnline(true))
    await step(() => [...polls.values()].forEach((poll) => poll.run()))
    await open(null)
    await open(captain)
    await step(() => [...polls.values()].forEach((poll) => poll.run()))
    focusManager.setFocused(undefined)
  })
})

test('a connection change forgets every attempt', async () => {
  await conversation('team-change', async ({ capy, type, send }) => {
    capy.loseAnswer = true
    capy.late = true
    await type('Check stock')
    await send()
    const id = JSON.stringify(['user', 'team-change', 1, revision, captain.projectId, captain.id])

    assert.equal(session.readAttempts(id).length, 1)
    await act(() => session.duringCapyConnectionChange(async () => {}))
    assert.equal(session.readAttempts(id).length, 0)
  })
})
