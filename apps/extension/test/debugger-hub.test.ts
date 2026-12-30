import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  attachDebugger,
  detachDebugger,
  isAttached,
  releaseDebuggerLinks,
  setAttachCheck,
  withDebuggerScope,
} from '../src/background/debugger-hub'
import { debuggerTabsToRelease, rememberDebuggerLink } from '../src/background/tab-manager'

const g = globalThis as unknown as { chrome?: unknown }
const previousChrome = g.chrome
let calls: string[] = []
let allowed = true
let onAttach = () => {}

beforeEach(() => {
  calls = []
  allowed = true
  onAttach = () => {}
  g.chrome = {
    debugger: {
      attach: async () => {
        calls.push('attach')
        onAttach()
      },
      detach: async () => {
        calls.push('detach')
      },
    },
  }
  setAttachCheck(async () => allowed)
})

afterEach(() => {
  setAttachCheck(async () => true)
  g.chrome = previousChrome
})

test('an allowed tab is attached once', async () => {
  await attachDebugger(901)
  await attachDebugger(901)
  expect(calls).toEqual(['attach'])
  expect(isAttached(901)).toBe(true)
})

test('a tab that is not allowed is never attached', async () => {
  allowed = false
  await expect(attachDebugger(902)).rejects.toThrow()
  expect(calls).toEqual([])
  expect(isAttached(902)).toBe(false)
})

test('a tab that stops being allowed while attaching is released', async () => {
  onAttach = () => {
    allowed = false
  }
  await expect(attachDebugger(903)).rejects.toThrow()
  expect(calls).toEqual(['attach', 'detach'])
  expect(isAttached(903)).toBe(false)
})

test('recovers an attachment kept by this extension after the worker restarts', async () => {
  onAttach = () => {
    throw new Error('Another debugger is already attached to the tab with id: 905.')
  }
  await attachDebugger(905)
  expect(isAttached(905)).toBe(true)
  await detachDebugger(905)
  expect(calls).toEqual(['attach', 'detach'])
})

test('does not claim a target when Chromium refuses to attach', async () => {
  onAttach = () => {
    throw new Error('Cannot attach to this target.')
  }
  await expect(attachDebugger(906)).rejects.toThrow('Cannot attach to this target.')
  await detachDebugger(906)
  expect(isAttached(906)).toBe(false)
  expect(calls).toEqual(['attach'])
})

test('an ordinary detach failure does not satisfy a simultaneous confirmed detach', async () => {
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger
  const native = Promise.withResolvers<void>()

  await attachDebugger(907)
  debug.detach = () => {
    calls.push('detach')

    return native.promise
  }
  debug.getTargets = async () => [{ tabId: 907, attached: true }]
  const ordinary = detachDebugger(907)
  const verified = detachDebugger(907, true).catch((error: unknown) => error)

  native.reject(new Error('Injected detach failure.'))
  await ordinary
  expect(await verified).toMatchObject({ message: 'Injected detach failure.' })
  expect(isAttached(907)).toBe(true)
  expect(calls).toEqual(['attach', 'detach'])
})

const storage = (
  write: () => void | Promise<void> = () => {},
  read: () => void | Promise<void> = () => {},
) => {
  const saved = {}
  const page = g.chrome as { storage?: unknown }

  page.storage = {
    session: {
      get: async () => {
        await read()

        return structuredClone(saved)
      },
      set: async (change: Record<string, unknown>) => {
        await write()
        Object.assign(saved, structuredClone(change))
      },
    },
  }
}

test('a scope that could not be saved does not start the native attachment', async () => {
  storage(() => {
    throw new Error('Temporary storage failure.')
  })
  const scope = { sessionKey: 'fixture-scope', isCurrent: () => true }

  await expect(withDebuggerScope(908, scope, () => attachDebugger(908))).rejects.toThrow(
    'Temporary storage failure.',
  )
  expect(calls).toEqual([])
  expect(isAttached(908)).toBe(false)
})

test('revocation during the scope write prevents a native attachment', async () => {
  const writing = Promise.withResolvers<void>()
  const saved = Promise.withResolvers<void>()
  let current = true

  storage(() => {
    writing.resolve()

    return saved.promise
  })
  const scope = { sessionKey: 'fixture-scope', isCurrent: () => current }
  const work = withDebuggerScope(910, scope, () => attachDebugger(910)).catch(
    (error: unknown) => error,
  )

  await writing.promise
  current = false
  saved.resolve()
  expect(await work).toBeInstanceOf(Error)
  expect(await debuggerTabsToRelease('fixture-scope')).toEqual([])
  expect(calls).not.toContain('attach')
})

test('a failed stop after restart keeps the link so the next stop can release it', async () => {
  storage()
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger

  await rememberDebuggerLink(909, 'fixture-scope')
  debug.detach = async () => {
    calls.push('failed detach')
    throw new Error('Temporary debugger failure.')
  }
  debug.getTargets = async () => [{ tabId: 909, attached: true }]
  expect(isAttached(909)).toBe(false)
  await releaseDebuggerLinks('fixture-scope')
  expect(await debuggerTabsToRelease('fixture-scope')).toEqual([909])
  debug.detach = async () => {
    calls.push('released')
  }
  await releaseDebuggerLinks('fixture-scope')
  expect(await debuggerTabsToRelease('fixture-scope')).toEqual([])
  expect(calls).toEqual(['failed detach', 'released'])
})

test('a failed cleanup write keeps a retryable link without keeping the native session', async () => {
  let writable = true

  storage(() => {
    if (!writable) throw new Error('Temporary storage failure.')
  })
  await withDebuggerScope(911, { sessionKey: 'fixture-scope', isCurrent: () => true }, () =>
    attachDebugger(911),
  )
  writable = false
  await releaseDebuggerLinks('fixture-scope')
  expect(isAttached(911)).toBe(false)
  expect(await debuggerTabsToRelease('fixture-scope')).toEqual([911])
  writable = true
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger

  debug.detach = async () => {
    throw new Error('Debugger is not attached to the tab with id: 911.')
  }
  await releaseDebuggerLinks('fixture-scope')
  expect(await debuggerTabsToRelease('fixture-scope')).toEqual([])
})

for (const broken of ['read', 'write'] as const) {
  test(`a registry that fails to ${broken} still lets a known tab go, one conversation at a time`, async () => {
    let fails = false
    const failure = () => {
      if (fails) throw new Error('Temporary storage failure.')
    }
    const tab = broken === 'read' ? 912 : 913

    storage(broken === 'write' ? failure : undefined, broken === 'read' ? failure : undefined)
    for (const sessionKey of [`one-${broken}`, `two-${broken}`]) {
      await withDebuggerScope(tab, { sessionKey, isCurrent: () => true }, () => attachDebugger(tab))
    }
    fails = true
    await releaseDebuggerLinks(`one-${broken}`)
    expect(isAttached(tab)).toBe(true)
    await releaseDebuggerLinks(`two-${broken}`)
    expect(isAttached(tab)).toBe(false)
    expect(calls).toEqual(['attach', 'detach'])
  })
}

test('the developer tools of the person do not keep a tab from being let go', async () => {
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger

  debug.getTargets = async () => [{ tabId: 904, attached: true }]
  debug.detach = async () => {
    throw new Error('Debugger is not attached to the tab with id: 904.')
  }
  await detachDebugger(904, true)
  debug.detach = async () => {
    throw new Error('Something else went wrong.')
  }
  await expect(detachDebugger(904, true)).rejects.toThrow('Something else')
})
