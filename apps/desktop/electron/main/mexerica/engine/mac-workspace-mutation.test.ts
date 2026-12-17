import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { macMutation, macMutationWorker } from './mac-workspace-mutation.ts'
import { workspaceEdits } from './workspace-edits.ts'

const addonSource = process.env.MEXERICA_TEST_MAC_MUTATE
const unknown = { message: 'WORKSPACE_MUTATION_OUTCOME_UNKNOWN' }

test(
  'the Mac worker preserves refusal, and leaves uncertain dispatched writes pending',
  {
    skip: !addonSource || !['linux', 'darwin'].includes(process.platform),
  },
  async (t) => {
    assert.ok(addonSource)
    const base = await mkdtemp(path.join(await realpath(tmpdir()), 'mac-mutation-host-'))

    t.after(() => rm(base, { recursive: true, force: true }))
    const root = path.join(base, 'project')
    const resources = path.join(base, 'resources')
    const addon = path.join(resources, 'mac-mutate.node')
    const worker = new URL(
      `../../../../local-runtime/mexerica/engine/${macMutationWorker.file}`,
      import.meta.url,
    )

    await mkdir(root)
    await mkdir(resources)
    await copyFile(addonSource, addon)
    await copyFile(worker, path.join(resources, macMutationWorker.file))
    const hash = createHash('sha256')
      .update(await readFile(addon))
      .digest('hex')
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')

    assert.ok(platform)
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    t.after(() => Object.defineProperty(process, 'platform', platform))
    const signal = new AbortController().signal
    const next = { text: 'next\n', mode: 0o600 }

    await macMutation(
      resources,
      hash,
      { root, relative: 'file.txt', change: { before: null, after: next } },
      signal,
    )
    assert.deepEqual(
      await macMutation(resources, hash, { root, relative: 'file.txt' }, signal),
      next,
    )
    await assert.rejects(
      macMutation(
        resources,
        hash,
        { root, relative: 'file.txt', change: { before: null, after: next } },
        signal,
      ),
      { message: 'Workspace mutation unavailable.' },
    )
    await assert.rejects(
      macMutation(
        resources,
        '0'.repeat(64),
        { root, relative: 'file.txt', change: { before: next, after: null } },
        signal,
      ),
      { message: 'Workspace mutation unavailable.' },
    )

    for (const relative of ['fail-sync.txt', 'exit-after-dispatch.txt']) {
      const records = new Map<string, string>()
      const scope = {
        owner: 'owner',
        actor: 'owner',
        deviceOwner: 'owner',
        team: 'team',
        chat: 'chat',
        device: 'device',
        folder: '01234567-89ab-cdef-0123-456789abcdef',
        turn: 'turn',
        offerHash: 'a'.repeat(64),
        requestId: 'request',
        mode: 'automatic' as const,
        turnOrigin: 'owner' as const,
      }
      const editor = workspaceEdits({
        current: () => scope,
        backup: {
          get: async (key) => records.get(key) ?? null,
          set: async (key, value) => {
            records.set(key, value)
          },
          delete: async (key) => {
            records.delete(key)
          },
        },
        classify: () => 'safe-to-display',
        approve: async (card) => ({ user: scope.owner, hash: card.hash }),
        read: (file) => macMutation(resources, hash, { root, relative: file }, signal),
        plan: async () => next.text,
        apply: async (file, before, after) => {
          await macMutation(
            resources,
            hash,
            { root, relative: file, change: { before, after } },
            signal,
          )
        },
      })
      const request = { operation: 'write' as const, path: relative, input: { content: next.text } }

      await assert.rejects(editor.perform(request), unknown)
      assert.match([...records.values()][0] ?? '', /^pending:/u)
      assert.ok((await readdir(root)).includes(relative))
      await assert.rejects(editor.undo(scope.requestId), {
        message: 'Workspace change unavailable.',
      })
      await assert.rejects(editor.perform(request), { message: 'Workspace change unavailable.' })
    }
  },
)
