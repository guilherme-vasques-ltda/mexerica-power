import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { TURN_META_VERSION } from '../../../shared/mexerica/turn-undo.ts'

import { begin, end, erase } from './engine.ts'
import { LIMITS } from './limits.ts'
import { remoteHistory } from './remote.ts'
import { markRestored, readRecord, undoTurn } from './restore.ts'
import { TurnTracker } from './tap.ts'
import { realBox, round } from './test-helpers.ts'
import { checkpointUndo } from './undo.ts'

import type { BotState, UndoDeps } from './undo.ts'

const OWNER = 'a'.repeat(32)

function setup(box: Awaited<ReturnType<typeof realBox>>, over: Partial<UndoDeps> = {}) {
  const trashed: string[] = []
  const told: [string, number][] = []
  const ops: Record<string, (...args: never[]) => Promise<unknown>> = {
    undo: (input: Parameters<typeof undoTurn>[0]) => undoTurn(input),
    markRestored: (...args: Parameters<typeof markRestored>) => markRestored(...args),
    erase: (base: string, target: string) => erase(base, target),
  }
  const undo = checkpointUndo({
    base: box.base,
    owner: () => OWNER,
    bots: () => Promise.resolve<BotState>('idle'),
    trash: (file) => {
      trashed.push(file)

      return Promise.resolve()
    },
    undone: (sessionId, files) => told.push([sessionId, files]),
    pool: {
      run: <T>(_key: string, op: string, args: unknown[], signal?: AbortSignal) =>
        op === 'undo'
          ? (undoTurn(args[0] as Parameters<typeof undoTurn>[0], signal) as Promise<T>)
          : (ops[op](...(args as never[])) as Promise<T>),
      seal: <T>(_key: string, op: string, args: unknown[]) =>
        ops[op](...(args as never[])) as Promise<T>,
      reopen: () => {},
    },
    ...over,
  })

  return { undo, trashed, told }
}

test('a conversation lists its rounds with counts and nothing of the folder', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => {
    box.write('a.txt', 'v2')
    box.write('b.txt', 'new')
  })
  const { undo } = setup(box)
  const turns = await undo.list('c1')

  assert.deepEqual(turns, [
    {
      checkpointId: record.id,
      turnKey: 'r1',
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      created: 1,
      modified: 1,
      deleted: 0,
      more: 0,
      undone: false,
    },
  ])
  assert.ok(!JSON.stringify(turns).includes(box.root))
  assert.deepEqual(await undo.list('other'), [])
  assert.deepEqual(await undo.list('../c1'), [])
  assert.deepEqual(await setup(box, { owner: () => 'c'.repeat(32) }).undo.list('c1'), [])
})

test('the preview names sizes, never content, and shows a file once across rounds', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  await round(box, () => box.write('a.txt', 'v2-two'), 'r1')
  await round(box, () => box.write('a.txt', 'v3'), 'r2')
  const { undo } = setup(box)
  const preview = await undo.preview('c1')

  assert.equal(preview.turns.length, 2)
  assert.deepEqual(
    preview.restorable.map((item) => [item.rel, item.beforeSize, item.afterSize]),
    [['a.txt', 6, 2]],
  )
  assert.deepEqual(preview.skipped, [])
  assert.ok(!JSON.stringify(preview).includes('v2-two'))
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v3')
})

test('undoing everything goes round by round, newest first, and tells the Bot once', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const first = await round(box, () => box.write('a.txt', 'v2'), 'r1')
  const second = await round(box, () => box.write('made.txt', 'new'), 'r2')
  const { undo, trashed, told } = setup(box)
  const outcome = await undo.restore('c1', [first.id, second.id])

  assert.ok(outcome.ok)
  assert.equal(outcome.stopped, false)
  assert.deepEqual(outcome.restored.map((item) => item.rel).sort(), ['a.txt', 'made.txt'])
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v1')
  assert.deepEqual(trashed, [path.join(box.root, 'made.txt')])
  assert.deepEqual(told, [['c1', 2]])
  assert.deepEqual(
    (await readRecord(box.vault, second.id)).restored.map((item) => item.rel),
    ['made.txt'],
  )
  assert.ok((await undo.list('c1')).every((turn) => turn.undone))
})

test('only the rounds asked, of that conversation and this account, are picked', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const first = await round(box, () => box.write('a.txt', 'v2'), 'r1')
  const second = await round(box, () => box.write('b.txt', 'new'), 'r2')
  const both = [first.id, second.id]
  const { undo } = setup(box)
  const picked = async (sessionId: string, ids: string[], owner = OWNER) =>
    (await setup(box, { owner: () => owner }).undo.preview(sessionId, ids)).turns.map(
      (turn) => turn.checkpointId,
    )

  assert.deepEqual(await picked('c1', [second.id]), [second.id])
  assert.deepEqual(await picked('other', both), [])
  assert.deepEqual(await picked('c1', both, 'c'.repeat(32)), [])
  const elsewhere = await undo.restore('other', both)

  assert.ok(elsewhere.ok)
  assert.deepEqual(elsewhere.restored, [])
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v2')
  assert.ok(existsSync(path.join(box.root, 'b.txt')))
})

test('nothing is undone while a Bot works, cannot be asked, or the option is off', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))

  for (const [over, block] of [
    [{ bots: () => Promise.resolve<BotState>('active') }, 'active'],
    [{ bots: () => Promise.resolve<BotState>('unknown') }, 'unknown'],
    [{ bots: () => Promise.reject(new Error('gone')) }, 'unknown'],
    [{ owner: () => null }, 'off'],
  ] as const) {
    const { undo, told } = setup(box, over)

    assert.deepEqual(await undo.restore('c1', [record.id]), { ok: false, block })
    assert.deepEqual(told, [])
  }
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v2')
})

test('one undo at a time per folder', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  const record = await round(box, () => box.write('a.txt', 'v2'))
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const { undo } = setup(box, {
    bots: async () => {
      await gate

      return 'idle'
    },
  })
  const first = undo.restore('c1', [record.id])
  const second = undo.restore('c1', [record.id])

  release()
  const outcomes = await Promise.all([first, second])

  assert.equal(outcomes.filter((outcome) => outcome.ok).length, 1)
  assert.deepEqual(
    outcomes.filter((outcome) => !outcome.ok),
    [{ ok: false, block: 'undoing' }],
  )
})

test('a file without a Trash to go to stays, and is not marked as undone', async (t) => {
  const box = await realBox()

  t.after(box.done)
  const record = await round(box, () => box.write('made.txt', 'new'))
  const { undo } = setup(box, { trash: () => Promise.reject(new Error('no trash')) })
  const outcome = await undo.restore('c1', [record.id])

  assert.ok(outcome.ok)
  assert.deepEqual(
    outcome.skipped.map((item) => [item.rel, item.reason]),
    [['made.txt', 'no_trash']],
  )
  assert.ok(existsSync(path.join(box.root, 'made.txt')))
  assert.deepEqual((await readRecord(box.vault, record.id)).restored, [])
})

test('a created file whose folder was swapped before the Trash is left alone', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('src/keep.txt', 'k')
  const record = await round(box, () => box.write('src/made.txt', 'new'))
  const outside = path.join(box.dir, 'outside')
  const { undo, trashed } = setup(box, {
    pool: {
      run: async <T>(_key: string, op: string, args: unknown[]) => {
        if (op !== 'undo') return markRestored(...(args as Parameters<typeof markRestored>)) as T
        const result = await undoTurn(args[0] as Parameters<typeof undoTurn>[0])

        mkdirSync(outside)
        renameSync(path.join(box.root, 'src'), path.join(box.dir, 'moved'))
        renameSync(path.join(box.dir, 'moved', 'made.txt'), path.join(outside, 'made.txt'))
        symlinkSync(outside, path.join(box.root, 'src'))

        return result as T
      },
      seal: () => Promise.reject(new Error('unused')),
      reopen: () => {},
    },
  })
  const outcome = await undo.restore('c1', [record.id])

  assert.ok(outcome.ok)
  assert.deepEqual(trashed, [])
  assert.deepEqual(
    outcome.skipped.map((item) => item.reason),
    ['changed_outside'],
  )
})

test('a created file changed after the check is not sent to the Trash', async (t) => {
  const box = await realBox()

  t.after(box.done)
  const record = await round(box, () => box.write('made.txt', 'new'))
  const { undo, trashed } = setup(box, {
    pool: {
      run: async <T>(_key: string, op: string, args: unknown[]) => {
        if (op !== 'undo') return markRestored(...(args as Parameters<typeof markRestored>)) as T
        const result = await undoTurn(args[0] as Parameters<typeof undoTurn>[0])

        writeFileSync(path.join(box.root, 'made.txt'), 'person')

        return result as T
      },
      seal: () => Promise.reject(new Error('unused')),
      reopen: () => {},
    },
  })
  const outcome = await undo.restore('c1', [record.id])

  assert.ok(outcome.ok)
  assert.deepEqual(trashed, [])
  assert.deepEqual(
    outcome.skipped.map((item) => [item.rel, item.reason]),
    [['made.txt', 'changed_outside']],
  )
  assert.equal(readFileSync(path.join(box.root, 'made.txt'), 'utf8'), 'person')
})

test('a prompt during the undo stops the rounds still to go', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  box.write('b.txt', 'v1')
  const first = await round(box, () => box.write('a.txt', 'v2'), 'r1')
  const second = await round(box, () => box.write('b.txt', 'v2'), 'r2')
  let calls = 0
  const holder: { undo?: ReturnType<typeof checkpointUndo> } = {}
  const { undo } = setup(box, {
    pool: {
      run: async <T>(_key: string, op: string, args: unknown[], signal?: AbortSignal) => {
        if (op !== 'undo') return markRestored(...(args as Parameters<typeof markRestored>)) as T
        calls += 1
        const result = await undoTurn(args[0] as Parameters<typeof undoTurn>[0], signal)

        if (calls === 1) holder.undo?.abortAll()

        return result as T
      },
      seal: () => Promise.reject(new Error('unused')),
      reopen: () => {},
    },
  })

  holder.undo = undo
  const outcome = await undo.restore('c1', [first.id, second.id])

  assert.ok(outcome.ok)
  assert.deepEqual(
    outcome.restored.map((item) => item.rel),
    ['b.txt'],
  )
  assert.deepEqual(
    outcome.skipped.map((item) => [item.rel, item.reason]),
    [['a.txt', 'bot_resumed']],
  )
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v2')
})

test("erasing takes only this account's copies", async (t) => {
  const box = await realBox()

  t.after(box.done)
  await round(box, () => box.write('a.txt', 'v1'))
  const { undo } = setup(box)

  assert.ok((await undo.usedBytes()) > 0)
  assert.equal(await undo.erase(), true)
  assert.equal(existsSync(path.join(box.base, OWNER)), false)
  assert.equal(await undo.usedBytes(), 0)
})

test('a round whose first scan stopped at its limit never sends an older file to the Trash', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'a')
  box.write('b.txt', 'b')
  box.write('z.txt', 'z')
  const deps = {
    limits: { ...LIMITS, entries: 2 },
    free: () => Promise.resolve(Number.MAX_SAFE_INTEGER),
  }
  const budget = { totalUsed: 0 }
  const begun = await begin(box.folder, [box.base], budget, new AbortController().signal, deps)

  assert.equal(begun.partial, true)
  rmSync(path.join(box.root, 'a.txt'))
  const record = await end(
    box.folder,
    [box.base],
    budget,
    { begun, turn: { teamId: 't', sessionId: 'c1', turnKey: 'r1' }, flags: [] },
    deps,
  )

  assert.ok(record?.flags.includes('partial'))
  const { undo, trashed } = setup(box)
  const outcome = await undo.restore('c1', [record!.id])

  assert.ok(outcome.ok)
  assert.deepEqual(trashed, [])
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'a')
  assert.equal(readFileSync(path.join(box.root, 'z.txt'), 'utf8'), 'z')
  assert.deepEqual(
    outcome.skipped.map((item) => [item.rel, item.change, item.reason]),
    [['z.txt', 'created', 'no_copy']],
  )
})

for (const order of [
  ['reader', 'writer'],
  ['writer', 'reader'],
]) {
  test(`shared folder, ${order[0]} finishes first: neither snapshot proves authorship`, async (t) => {
    const box = await realBox()

    t.after(box.done)
    box.write('a/item.txt', 'first')
    box.write('b/item.txt', 'untouched')
    const budget = { totalUsed: 0 }
    const deps = { free: () => Promise.resolve(Number.MAX_SAFE_INTEGER) }
    const records = new Map<string, Awaited<ReturnType<typeof end>>>()
    const tracker = new TurnTracker({
      owner: () => OWNER,
      accept: () => Promise.resolve(box.folder),
      begin: (folder, signal) => begin(folder, [box.base], budget, signal, deps),
      end: async (folder, begun, turn, flags) => {
        const record = await end(folder, [box.base], budget, { begun, turn, flags }, deps)

        records.set(turn.sessionId, record)
      },
    })
    const socket = {}
    const start = (sessionId: string, id: number) =>
      tracker.start(
        socket,
        id,
        sessionId,
        { v: TURN_META_VERSION, owner: OWNER, teamId: 't', sessionId, turnKey: `key-${sessionId}` },
        box.root,
      )?.ready
    const snapshots = await Promise.all([start('reader', 1), start('writer', 2)])

    assert.ok(snapshots.every(Boolean))
    assert.equal(readFileSync(path.join(box.root, 'a/item.txt'), 'utf8'), 'first')
    box.write('a/item.txt', 'new version')
    for (const sessionId of order) {
      tracker.replied(socket, sessionId === 'reader' ? 1 : 2)
      await Promise.all(tracker.settling)

      const record = records.get(sessionId)

      assert.ok(record)
      assert.deepEqual(
        record.files.map((f) => [f.rel, f.skip]),
        [['a/item.txt', 'overlapped']],
      )
      const { undo } = setup(box)

      assert.equal((await undo.list(sessionId))[0]?.overlapped, true)
      assert.deepEqual((await undo.preview(sessionId)).restorable, [])
      const result = await undo.restore(sessionId, [record.id])

      assert.ok(result.ok)
      assert.deepEqual(result.restored, [])
    }
    assert.equal(readFileSync(path.join(box.root, 'a/item.txt'), 'utf8'), 'new version')
    assert.equal(readFileSync(path.join(box.root, 'b/item.txt'), 'utf8'), 'untouched')
  })
}

test('remote undo binds one preview to this owner, team, machine, round and selection', async (t) => {
  const box = await realBox()

  t.after(box.done)
  box.write('a.txt', 'v1')
  await round(box, () => box.write('a.txt', 'v2'))
  const { undo } = setup(box)
  let epoch = 1
  let time = 0
  const run = remoteHistory(
    undo,
    () => ({ userId: 'owner', epoch }),
    () => time,
  )
  const query = {
    userId: 'owner',
    teamId: 't',
    sessionId: 'c1',
    runtimeId: 'r',
    action: 'historyPreview',
  }
  const preview = async () => {
    const result = await run(query)

    assert.ok(result && 'ticket' in result)

    return { ...query, action: 'historyRestore', ticket: result.ticket, rels: ['a.txt'] }
  }

  assert.equal(await run({ ...query, userId: 'guest' }), null)
  assert.deepEqual(await run({ ...query, teamId: 'another' }), {
    turns: [],
    restorable: [],
    skipped: [],
  })
  const first = await preview()

  assert.equal(await run({ ...first, runtimeId: 'different' }), null)
  assert.equal(await run({ ...first, rels: ['other.txt'] }), null)
  assert.equal(await run(first), null)
  const second = await preview()

  epoch++
  assert.equal(await run(second), null)
  const old = await preview()

  time = 130000
  assert.equal(await run(old), null)
  const changed = await preview()

  box.write('a.txt', 'manual')
  assert.equal(await run(changed), null)
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'manual')
  box.write('a.txt', 'v2')
  const final = await preview()
  const result = await run(final)

  assert.ok(result && 'ok' in result && result.ok)
  assert.equal(readFileSync(path.join(box.root, 'a.txt'), 'utf8'), 'v1')
  assert.equal(await run(final), null)
})
