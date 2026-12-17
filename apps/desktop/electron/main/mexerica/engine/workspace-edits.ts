import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import {
  evaluateWorkspaceEdit,
  isWorkspaceEditPathAllowed,
  snapshotWorkspaceEditFile,
} from './workspace-edit-policy.ts'

import type { WorkspaceEditInput } from './workspace-edit-policy.ts'
import type { KeyStore } from '../compatible-connection.ts'

export type FileVersion = { text: string; mode: number }
type Scope = WorkspaceEditInput['scope']
type EditRequest =
  | { operation: 'write'; path: string; input: { content: string } }
  | { operation: 'edit'; path: string; input: { oldText: string; newText: string } }
type Card = { scope: Scope; path: string; diff: string; hash: string }
type Backup = {
  path: string
  before: FileVersion | null
  after: WorkspaceEditInput['changes'][number]['after']
}
export type EditHost = {
  current: () => Scope | null
  backup: KeyStore
  classify: (path: string, text: string) => WorkspaceEditInput['contentSafety']
  approve: (card: Card) => Promise<{ hash: string; user: string } | null>
  read: (path: string) => Promise<FileVersion | null>
  plan: (
    operation: EditRequest['operation'],
    before: string | null,
    input: EditRequest['input'],
  ) => Promise<string>
  apply: (path: string, before: FileVersion | null, after: FileVersion | null) => Promise<void>
}

const active = new Set<string>()
const refuse = (): never => {
  throw new Error('Workspace change unavailable.')
}
const digest = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')

function version(file: FileVersion | null) {
  if (file === null) return null
  if (
    typeof file.text !== 'string' ||
    Buffer.byteLength(file.text) > 32768 ||
    /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(file.text.replaceAll(/[\n\r\t]/gu, ''))
  )
    return refuse()

  return snapshotWorkspaceEditFile(Buffer.from(file.text), file.mode)
}

function difference(before: string, after: string) {
  const lines = (text: string) => (text ? text.split(/(?<=\n)/u) : [])
  const left = lines(before)
  const right = lines(after)
  let start = 0
  let end = 0

  while (start < left.length && left[start] === right[start]) start++
  while (
    end < Math.min(left.length, right.length) - start &&
    left[left.length - end - 1] === right[right.length - end - 1]
  )
    end++
  const removed = left.slice(start, left.length - end)
  const added = right.slice(start, right.length - end)
  const diff = [
    `@@ ${String(start + 1)} @@`,
    ...removed.map((line) => `-${JSON.stringify(line)}`),
    ...added.map((line) => `+${JSON.stringify(line)}`),
  ].join('\n')

  return { diff, removed: removed.length, added: added.length }
}

async function exclusive<T>(
  host: EditHost,
  id: string,
  execute: (key: string, scope: Scope) => Promise<T>,
) {
  const current = host.current()

  if (!current || !/^[\w-]{1,128}$/u.test(id)) return refuse()
  const scope = { ...current }
  const { owner, team, chat, device, folder } = scope
  const account = digest([owner, team, chat, device, folder])
  const record = `engine-undo-v1-${digest([account, id])}`

  if (!owner || device === '' || scope.deviceOwner !== owner || active.has(account)) return refuse()
  active.add(account)
  try {
    return await execute(record, scope)
  } finally {
    active.delete(account)
  }
}

export function workspaceEdits(host: EditHost) {
  const check = (scope: Scope) => {
    if (!isDeepStrictEqual(scope, host.current())) refuse()
  }
  const safe = (path: string, file: FileVersion | null) => {
    if (file && host.classify(path, file.text) !== 'safe-to-display') refuse()

    return version(file)
  }

  async function perform(request: EditRequest) {
    const { operation, path, input } = structuredClone(request)
    const current = host.current()

    if (!current || !isWorkspaceEditPathAllowed(path) || !['edit', 'write'].includes(operation))
      return refuse()

    return exclusive(host, current.requestId, async (key, scope) => {
      if ((await host.backup.get(key)) !== null) return refuse()
      check(scope)
      const before = await host.read(path)
      const prior = safe(path, before)
      const text = await host.plan(operation, before?.text ?? null, input)
      const after = { text, mode: before?.mode ?? 0o600 }
      const next = safe(path, after)
      const { diff, added, removed } = difference(before?.text ?? '', text)
      const plan = {
        scope,
        operation,
        changes: [{ path, before: prior, after: next }],
        diff,
        priorRemovedFiles: 0,
        contentSafety: 'safe-to-display',
      } satisfies WorkspaceEditInput
      const decision = evaluateWorkspaceEdit(plan)

      if (decision.decision === 'refuse') return refuse()
      check(scope)
      if (decision.decision === 'ask') {
        const card = { scope: { ...scope }, path, diff, hash: decision.hash }
        const reply = await host.approve(card)

        if (reply?.user !== scope.owner || reply.hash !== decision.hash) return refuse()
      }
      check(scope)
      const live = safe(path, await host.read(path))
      const final = evaluateWorkspaceEdit({
        ...plan,
        changes: [{ path, before: live, after: safe(path, after) }],
      })

      if (final.decision !== decision.decision || final.hash !== decision.hash) return refuse()
      const stored = JSON.stringify({ path, before, after: next } satisfies Backup)

      const pending = 'pending:' + stored

      await host.backup.set(key, pending)
      if ((await host.backup.get(key)) !== pending) return refuse()
      check(scope)
      await host.apply(path, before, after)
      await host.backup.set(key, stored)

      return { path, added, removed, alerts: decision.alerts, requestId: scope.requestId }
    })
  }

  async function undo(requestId: string) {
    return exclusive(host, requestId, async (key, scope) => {
      if (scope.actor !== scope.owner || scope.turnOrigin !== 'owner') return refuse()
      const stored = await host.backup.get(key)

      if (!stored || stored === 'consumed' || stored.startsWith('pending:')) return refuse()
      const { path, before, after } = JSON.parse(stored) as Backup

      if (!isWorkspaceEditPathAllowed(path) || after?.kind !== 'file') return refuse()
      safe(path, before)
      check(scope)
      const live = await host.read(path)

      if (!live || !isDeepStrictEqual(safe(path, live), after)) return refuse()
      check(scope)
      await host.backup.set(key, 'pending:' + stored)
      check(scope)
      await host.apply(path, live, before)
      await host.backup.set(key, 'consumed')
    })
  }

  return { perform, undo }
}
