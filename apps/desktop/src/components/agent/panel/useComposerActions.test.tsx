// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { useComposerState } = await import('./useComposerState')
const { useComposerActions } = await import('./useComposerActions')
const { createRoot } = await import('react-dom/client')
const { api } = await import('../../../api')
const { registerNextPendingConversation } =
  await import('../../../mexerica/quick-send/nextPendingConversation')
const { mentionedChipOffsets } = await import('./draftMentionSpans')
const { readEditorText } = await import('./composerSerialize')
const { toast } = await import('../../ui/toast')

type Options = Parameters<typeof useComposerActions>[1]

const retract = async () => ({ text: 'retracted', filePaths: [] })

async function mount(overrides: Partial<Options> = {}) {
  const host = document.createElement('div')
  const sent: [string, string[]][] = []
  const modes: unknown[] = []
  let actions!: ReturnType<typeof useComposerActions>
  let shown = 'A'

  function Editor({ draftKey = 'A' }: { draftKey?: string }) {
    const state = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })

    actions = useComposerActions(state, {
      draftKey,
      readOnly: false,
      streaming: false,
      clearStoredDraft: () => {},
      onSend: (text, files, _mentions, options) => {
        sent.push([text, files])
        modes.push(options?.mode)

        return true
      },
      recall: { history: ['older', 'wrapped message'], retract },
      ...overrides,
    })

    return createElement('div', {
      ref: state.ref,
      contentEditable: true,
      onKeyDown: actions.onKeyDown,
    })
  }

  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()

  const render = (draftKey = shown) => {
    shown = draftKey

    return act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(Editor, { draftKey })),
      ),
    )
  }

  await render('A')
  const editor = host.firstElementChild as HTMLDivElement
  const key = (value: string) =>
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }),
    )

  return {
    editor,
    key,
    sent,
    modes,
    switchDraft: (key = 'B') => render(key),
    block: (sendBlocked: boolean) => {
      overrides.sendBlocked = sendBlocked

      return render()
    },
    actions: () => actions,
    unmount: () => act(() => root.unmount()),
  }
}

for (const method of ['Enter', 'button']) {
  test(`${method} sends the last image with its text as soon as its chip appears`, async () => {
    const pane = await mount()
    const picker = spyOn(api, 'selectLocalFile').mockResolvedValue(['/test.png'])

    try {
      pane.editor.textContent = 'look'
      await act(async () => {
        pane.actions().selectAttachment()
        await Promise.resolve()
        if (method === 'Enter') pane.key('Enter')
        else pane.actions().submit()
        pane.key('Enter')
      })
      assert.deepEqual(pane.sent, [['look [Image #1]', ['/test.png']]])
      assert.equal(pane.editor.textContent, '')
    } finally {
      picker.mockRestore()
      await pane.unmount()
    }
  })
}

test('Up moves into a leading blank line', async () => {
  const pane = await mount()
  const { editor, key } = pane

  try {
    editor.innerHTML = '<br>draft'
    window.getSelection()?.collapse(editor, 1)
    assert.equal(key('ArrowUp'), true)
    assert.equal(editor.textContent, 'draft')
  } finally {
    await pane.unmount()
  }
})

test('Up recalls from an empty editor but keeps a wrapped recalled message', async () => {
  const pane = await mount()
  const { editor, key } = pane

  try {
    window.getSelection()?.collapse(editor, 0)
    await act(async () => {
      assert.equal(key('ArrowUp'), false)
    })
    assert.equal(editor.textContent, 'wrapped message')
    const rows = [new DOMRect(0, 0, 80, 18), new DOMRect(0, 24, 50, 18)]
    const layout = spyOn(Range.prototype, 'getClientRects').mockImplementation(function (
      this: Range,
    ) {
      const rects = this.collapsed ? [] : rows

      return Object.assign(rects, { item: (i: number) => rects[i] ?? null })
    })

    try {
      assert.equal(key('ArrowUp'), true)
      assert.equal(editor.textContent, 'wrapped message')
    } finally {
      layout.mockRestore()
    }
  } finally {
    await pane.unmount()
  }
})

async function pendingPaste(overrides?: Partial<Options>) {
  const pane = await mount(overrides)
  const local = spyOn(api, 'getPathForFile').mockReturnValue('')
  const dirs = spyOn(api, 'attachmentDirectoryPaths').mockResolvedValue([])
  const save = spyOn(api, 'savePastedAttachments')
  const paste = async () => {
    const result = Promise.withResolvers<string[]>()

    save.mockReturnValueOnce(result.promise)
    await act(async () => {
      const file = new File(['png'], 'screenshot.png', { type: 'image/png' })

      pane.actions().onPaste({
        preventDefault: () => {},
        clipboardData: { files: [file], items: [] },
      } as unknown as React.ClipboardEvent<HTMLDivElement>)
    })

    return result
  }

  return {
    ...pane,
    save,
    paste,
    cleanup: async () => {
      local.mockRestore()
      dirs.mockRestore()
      save.mockRestore()
      await pane.unmount()
    },
  }
}

for (const method of ['Enter', 'button']) {
  test(`${method} waits for local paste preparation and submits exactly once`, async () => {
    const pane = await pendingPaste()

    try {
      pane.editor.textContent = 'look'
      const first = await pane.paste()
      const second = method === 'button' ? await pane.paste() : null

      await act(async () => {
        if (method === 'Enter') pane.key('Enter')
        else pane.actions().submit()
        pane.key('Enter')
        second?.resolve(['/second.png'])
      })
      await act(async () => first.resolve(['/first.png']))
      if (second)
        assert.deepEqual(pane.sent, [['look [Image #1] [Image #2]', ['/first.png', '/second.png']]])
      else assert.deepEqual(pane.sent, [['look [Image #1]', ['/first.png']]])
    } finally {
      await pane.cleanup()
    }
  })
}

test('failed paste keeps the draft and retry needs a fresh submit', async () => {
  const pane = await pendingPaste()

  try {
    pane.editor.textContent = 'draft'
    const image = await pane.paste()

    await act(async () => {
      pane.key('Enter')
      image.reject(new Error('disk full'))
    })
    assert.equal(pane.actions().pastes.items[0]?.status, 'failed')
    pane.save.mockResolvedValueOnce(['/retry.png'])
    await act(async () => pane.actions().pastes.retry(0))
    assert.deepEqual(pane.sent, [])
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [['draft [Image #1]', ['/retry.png']]])
  } finally {
    await pane.cleanup()
  }
})

test('removing a paste cancels the waiting send and ignores late completion', async () => {
  const pane = await pendingPaste()

  try {
    pane.editor.textContent = 'draft'
    const image = await pane.paste()

    await act(async () => {
      pane.key('Enter')
      pane.actions().pastes.remove(0)
      image.resolve(['/ignored.png'])
    })
    assert.deepEqual(pane.sent, [])
    assert.equal(pane.actions().pastes.items.length, 0)
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [['draft', []]])
  } finally {
    await pane.cleanup()
  }
})

test('changing conversations cancels a deferred send and ignores the old clipboard result', async () => {
  const pane = await pendingPaste()

  try {
    const img = await pane.paste()

    await act(async () => pane.actions().submit())
    assert.equal(pane.actions().pastes.waiting, true)
    await pane.switchDraft()
    pane.editor.replaceChildren('other draft')
    await act(async () => img.resolve(['/late.png']))
    assert.deepEqual(pane.sent, [])
    assert.equal(pane.editor.textContent, 'other draft')
    assert.equal(pane.actions().pastes.items.length, 0)
    assert.equal(pane.actions().pastes.waiting, false)
  } finally {
    await pane.cleanup()
  }
})

test('typing after requesting send keeps the edited draft and preserves the paste position', async () => {
  const pane = await pendingPaste()

  try {
    pane.editor.textContent = 'before'
    const img = await pane.paste()

    await act(async () => {
      pane.actions().submit()
      pane.editor.append('after')
      pane.actions().pastes.edited()
      img.resolve(['/late.png'])
    })
    assert.deepEqual(pane.sent, [])
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [['before [Image #1] after', ['/late.png']]])
  } finally {
    await pane.cleanup()
  }
})

for (const key of ['ArrowUp', 'Escape']) {
  test(`${key} preserves a pending image-only paste`, async () => {
    const pane = await pendingPaste()

    try {
      const image = await pane.paste()

      window.getSelection()?.collapse(pane.editor, 0)
      await act(async () => void pane.key(key))
      await act(async () => image.resolve(['/first.png']))
      await act(async () => pane.actions().submit())
      assert.deepEqual(pane.sent, [['[Image #1]', ['/first.png']]])
    } finally {
      await pane.cleanup()
    }
  })
}

for (const mode of ['queue', 'steer', 'computerWait'] as const) {
  test(`a ${mode} send waits for the paste and keeps its mode`, async () => {
    // An offline computer blocks every other way of sending.
    const pane = await pendingPaste({ sendBlocked: mode === 'computerWait' })

    try {
      pane.editor.textContent = 'look'
      const image = await pane.paste()

      await act(async () => {
        if (mode === 'steer') pane.actions().submitNow()
        else pane.actions().submit(mode)
        pane.actions().submit(mode)
      })
      assert.deepEqual(pane.sent, [])
      assert.equal(pane.actions().pastes.waiting, true)
      await act(async () => image.resolve(['/first.png']))
      assert.deepEqual(pane.sent, [['look [Image #1]', ['/first.png']]])
      assert.deepEqual(pane.modes, [mode])
    } finally {
      await pane.cleanup()
    }
  })
}

for (const outcome of ['sent', 'failed'] as const) {
  test(`send and next opens the next conversation only after the send (${outcome})`, async () => {
    const steps: string[] = []
    const unregister = registerNextPendingConversation(
      () => () => void steps.push('next'),
      () => 'A',
    )
    const pane = await pendingPaste({
      hasNextPending: true,
      onSend: () => {
        steps.push('send')

        return true
      },
    })

    try {
      const image = await pane.paste()

      await act(async () => {
        pane.actions().submitAndNext()
        pane.actions().submitAndNext()
      })
      assert.deepEqual(steps, [])
      await act(async () => {
        if (outcome === 'sent') image.resolve(['/first.png'])
        else image.reject(new Error('disk full'))
      })
      assert.deepEqual(steps, outcome === 'sent' ? ['send', 'next'] : [])
    } finally {
      unregister()
      await pane.cleanup()
    }
  })
}

test('offline with a server that takes only text, a draft with a pending paste stays', async () => {
  // The composer blocks the send here: only text can be kept (MEP-725).
  const pane = await pendingPaste({ sendBlocked: true })

  try {
    pane.editor.textContent = 'later'
    const image = await pane.paste()

    await act(async () => {
      pane.key('Enter')
      pane.actions().submit()
    })
    await act(async () => image.resolve(['/first.png']))
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [])
    assert.equal(readEditorText(pane.editor), 'later [Image #1]')
  } finally {
    await pane.cleanup()
  }
})

test('a key in the message is still held once the paste is ready', async () => {
  const pane = await pendingPaste()
  const key = `sk-ant-api03-${'aB3dE5fG7h'.repeat(9)}`

  try {
    pane.editor.textContent = key
    const image = await pane.paste()

    await act(async () => pane.actions().submit())
    await act(async () => image.resolve(['/first.png']))
    assert.deepEqual(pane.sent, [])
    assert.equal(pane.actions().hasSecretDraft, true)
    await act(async () => pane.actions().secretDialog.props.onSendAnyway())
    assert.deepEqual(pane.sent, [[`${key} [Image #1]`, ['/first.png']]])
  } finally {
    await pane.cleanup()
  }
})

test('text or files added by the app while a send waits cancel it', async () => {
  const pane = await pendingPaste()
  const picker = spyOn(api, 'selectLocalFile').mockResolvedValue(['/notes.txt'])

  try {
    const image = await pane.paste()

    await act(async () => {
      pane.actions().submit()
      pane.actions().selectAttachment()
    })
    await act(async () => image.resolve(['/first.png']))
    assert.deepEqual(pane.sent, [])
    assert.equal(pane.actions().pastes.waiting, false)
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [['[Image #1]', ['/notes.txt', '/first.png']]])
  } finally {
    picker.mockRestore()
    await pane.cleanup()
  }
})

test('an image pasted while the previous message is leaving stays for the next one', async () => {
  const leaving = Promise.withResolvers<boolean>()
  const sent: unknown[] = []
  const pane = await pendingPaste({
    onSend: (text, files) => {
      sent.push([text, files])

      return sent.length === 1 ? leaving.promise : true
    },
  })

  try {
    pane.editor.innerHTML = '<div>first</div>'
    await act(async () => pane.actions().submit())
    const image = await pane.paste()

    await act(async () => leaving.resolve(true))
    await act(async () => image.resolve(['/next.png']))
    await act(async () => pane.actions().submit())
    assert.deepEqual(sent, [
      ['first', []],
      ['[Image #1]', ['/next.png']],
    ])
  } finally {
    await pane.cleanup()
  }
})

test('pasted files are saved one at a time, so equal names never share a path', async () => {
  const pane = await pendingPaste()

  try {
    const first = await pane.paste()
    const second = await pane.paste()

    assert.equal(pane.save.mock.calls.length, 1)
    await act(async () => first.reject(new Error('disk full')))
    assert.equal(pane.save.mock.calls.length, 2)
    await act(async () => second.resolve(['/second.png']))
    assert.deepEqual(
      pane.actions().pastes.items.map((item) => item.status),
      ['failed', 'pending'],
    )
    await act(async () => pane.actions().pastes.remove(0))
    await act(async () => pane.actions().submit())
    assert.deepEqual(pane.sent, [['[Image #1]', ['/second.png']]])
  } finally {
    await pane.cleanup()
  }
})

test('the send-first-queued shortcut sends the pending paste instead', async () => {
  let first = 0
  const pane = await pendingPaste({
    onSendFirstQueued: () => {
      first += 1
    },
  })

  try {
    const image = await pane.paste()

    await act(async () => {
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }])
        pane.editor.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true,
            ...modifier,
          }),
        )
    })
    await act(async () => image.resolve(['/first.png']))
    assert.equal(first, 0)
    assert.deepEqual(pane.sent, [['[Image #1]', ['/first.png']]])
  } finally {
    await pane.cleanup()
  }
})

test('the pending marker is not counted in the saved mention positions', () => {
  const editor = document.createElement('div')

  editor.innerHTML =
    'see <span data-pending-image="">…</span> <span data-mention-user-id="u1">@Ana</span>'
  assert.deepEqual(mentionedChipOffsets(editor), [{ offset: 5, id: 'u1', displayName: 'Ana' }])
})

test('Enter while blocked sends once, as soon as it may, and only the same draft', async () => {
  const pane = await mount({ sendBlocked: true })

  try {
    pane.editor.textContent = 'hello'
    await act(async () => {
      pane.key('Enter')
      pane.key('Enter')
    })
    assert.equal(pane.sent.length, 0)
    assert.equal(pane.actions().holdingEnter, true, 'the button shows that it is on its way')
    await pane.block(false)
    assert.deepEqual(pane.sent, [['hello', []]], 'once, with two presses')
    assert.equal(pane.actions().holdingEnter, false)
  } finally {
    await pane.unmount()
  }
})

test('a draft changed, erased or left while Enter waits does not go by itself', async () => {
  for (const change of ['edit', 'erase', 'switch'] as const) {
    const pane = await mount({ sendBlocked: true })

    try {
      pane.editor.textContent = 'hello'
      await act(async () => {
        pane.key('Enter')
      })
      if (change === 'switch') {
        await pane.switchDraft()
        assert.equal(pane.actions().holdingEnter, false, 'the other chat waits for nothing')
        await pane.switchDraft('A')
      } else
        await act(async () => {
          pane.editor.textContent = change === 'edit' ? 'hello, wait' : ''
        })
      await pane.block(false)
      assert.equal(pane.sent.length, 0, change)
      assert.equal(pane.actions().holdingEnter, false, change)
    } finally {
      await pane.unmount()
    }
  }
})

test('a draft changed and put back after Enter waits for another Enter', async () => {
  const pane = await mount({ sendBlocked: true })

  try {
    pane.editor.textContent = 'hello'
    await act(async () => {
      pane.key('Enter')
    })
    await act(async () => {
      pane.editor.textContent = 'hell'
      pane.actions().onEdit()
      pane.editor.textContent = 'hello'
      pane.actions().onEdit()
    })
    await pane.block(false)
    assert.equal(pane.sent.length, 0)
  } finally {
    await pane.unmount()
  }
})

test('Enter that cannot go in time says why, and the draft stays', async () => {
  const timers: (() => void)[] = []
  const later = spyOn(globalThis, 'setTimeout').mockImplementation(((
    run: () => void,
    ms?: number,
  ) => {
    if (ms === 20_000) timers.push(run)

    return 0
  }) as unknown as typeof setTimeout)
  const told = spyOn(toast, 'info').mockImplementation(() => '')
  const pane = await mount({ sendBlocked: true, sendBlockedReason: 'Its computer is offline' })

  try {
    pane.editor.textContent = 'hello'
    await act(async () => {
      pane.key('Enter')
    })
    await act(async () => timers.at(-1)!())
    assert.deepEqual(told.mock.calls[0]?.[0], 'Its computer is offline')
    assert.equal(pane.editor.textContent, 'hello')
    await pane.block(false)
    assert.equal(pane.sent.length, 0, 'no longer waiting')
  } finally {
    later.mockRestore()
    told.mockRestore()
    await pane.unmount()
  }
})

test('with no computer behind the page, a pasted or dropped file says where to attach it', async () => {
  const told = spyOn(toast, 'info').mockImplementation(() => '')
  const dropRegisterRef: NonNullable<Options['dropRegisterRef']> = { current: null }
  const pane = await pendingPaste({ dropRegisterRef })

  Object.assign(globalThis, { mexericaNoComputer: true })
  try {
    await pane.paste()
    await act(async () => dropRegisterRef.current?.({ files: [], items: [] } as never))
    await act(async () => pane.actions().selectAttachment())
    assert.deepEqual(
      told.mock.calls.map(([text]) => text),
      Array(3).fill('To attach a file, use the Mexerica app.'),
    )
    assert.equal(pane.save.mock.calls.length, 0)
  } finally {
    Reflect.deleteProperty(globalThis, 'mexericaNoComputer')
    told.mockRestore()
    await pane.cleanup()
  }
})
