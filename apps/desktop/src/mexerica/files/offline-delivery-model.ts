import type { OfflineAttachment } from './offline-outbox.ts'

import type {
  DeliveryDraft,
  DeliveryExecution,
  DeliveryPorts,
  DeliveryScope,
  Entry,
  StoredUpload,
} from './offline-delivery-types.ts'

export type {
  DeliveryDraft,
  DeliveryPorts,
  DeliveryScope,
  StoredUpload,
} from './offline-delivery-types.ts'

export function deliveryExecution({ runtime, model, mode }: DeliveryExecution): DeliveryExecution {
  return { runtime, ...(model ? { model } : {}), mode }
}

const sameScope = (a: DeliveryScope, b: DeliveryScope | null) =>
  b !== null && a.device === b.device && a.hub === b.hub && a.user === b.user && a.team === b.team

const matches = (file: OfflineAttachment, upload: StoredUpload) =>
  upload.uploadId === file.uploadId &&
  upload.length === file.size &&
  upload.sha256 === file.sha256 &&
  Boolean(upload.id)

const selectionOnly = ({
  path,
  uploadId,
  sha256,
  size,
  mtimeMs,
}: OfflineAttachment): OfflineAttachment => ({ path, uploadId, sha256, size, mtimeMs })

export function offlineDeliveryModel(ports: DeliveryPorts) {
  const { id, server, store, online, now } = ports
  const active = new Set<string>()
  const uploads = new Map<string, { controller: AbortController; scope: DeliveryScope }>()
  const uploadKey = (messageId: string, uploadId: string) => JSON.stringify([messageId, uploadId])

  function current(scope: DeliveryScope) {
    return sameScope(scope, ports.scope())
  }

  async function set(
    draft: DeliveryDraft,
    update: Partial<Pick<DeliveryDraft, 'status' | 'files'>>,
  ) {
    if (!current(draft.scope)) return null
    const next = { ...draft, ...update, revision: draft.revision + 1 }

    return (await store.replace(draft.scope, next, draft.revision)) && current(draft.scope)
      ? next
      : null
  }

  function stage(draft: DeliveryDraft, index: number, entry: Entry) {
    return set(draft, { files: draft.files.map((file, at) => (at === index ? entry : file)) })
  }

  async function confirm(
    draft: DeliveryDraft,
    index: number,
    selection: OfflineAttachment,
    upload: StoredUpload,
  ) {
    if (!matches(selection, upload)) return null
    if (!Number.isFinite(upload.expiresAt) || upload.expiresAt <= now())
      return await stage(draft, index, { selection, status: 'expired' })

    return await stage(draft, index, { selection, status: 'ready', upload })
  }

  async function fileForSend(draft: DeliveryDraft, index: number) {
    const { scope, conversationId } = draft
    const entry = draft.files[index]

    if (!entry) return null
    const { selection } = entry

    if (entry.status === 'ready' && entry.upload) {
      if (entry.upload.expiresAt > now()) return draft

      return await stage(draft, index, { selection, status: 'expired' })
    }
    if (entry.status === 'expired' || entry.status === 'changed') return draft
    if (entry.status === 'unconfirmed') {
      const answer = await server.verifyUpload(scope, conversationId, selection)

      if (!current(scope) || !online()) return null
      if (answer.type === 'unknown') return draft
      if (answer.type === 'confirmed') return await confirm(draft, index, selection, answer.upload)
    }
    if (!(await server.verifyLocal(selection)))
      return await stage(draft, index, { selection, status: 'changed' })
    const sending = await stage(draft, index, { selection, status: 'unconfirmed' })

    if (!sending || !current(scope) || !online()) return null
    const controller = new AbortController()
    const key = uploadKey(draft.id, selection.uploadId)

    uploads.set(key, { controller, scope })
    try {
      const upload = await server
        .transfer(
          scope,
          conversationId,
          selection,
          (percent) => {
            if (!controller.signal.aborted && current(scope) && Number.isFinite(percent))
              ports.progress?.(draft.id, selection.uploadId, Math.max(0, Math.min(100, percent)))
          },
          controller.signal,
        )
        .catch(() => null)

      return upload && !controller.signal.aborted
        ? await confirm(sending, index, selection, upload)
        : sending
    } finally {
      uploads.delete(key)
    }
  }

  async function send(draft: DeliveryDraft) {
    const { scope, conversationId } = draft
    const caps = await server.capabilities(scope).catch(() => null)

    if (!current(scope) || !online()) return
    if (draft.status === 'unconfirmed') {
      const checked = await server.receipt(scope, conversationId, draft.id)

      if (!current(scope)) return
      if (checked.type === 'accepted') {
        await store.remove(scope, draft.id, draft.revision)

        return
      }
      if (checked.type !== 'not_seen' || caps?.receipts !== 1) return
    }
    if (caps?.receipts !== 1 || (draft.files.length > 0 && caps.uploads !== 1)) return
    let next: DeliveryDraft | null = draft

    for (let index = 0; index < draft.files.length; index++) {
      if (!next || !current(scope) || !online()) return
      next = await fileForSend(next, index)
    }
    if (!next || !current(scope) || !online()) return
    const groups: string[] = []

    for (const { status, upload } of next.files) {
      if (status !== 'ready' || !upload || upload.expiresAt <= now()) return
      groups.push(upload.id)
    }
    const marked = await set(next, { status: 'unconfirmed' })

    if (!marked || !current(scope) || !online()) return
    const accepted = await server.submit(scope, {
      id: marked.id,
      conversationId,
      text: marked.text,
      groups,
      ...(marked.execution ? { execution: deliveryExecution(marked.execution) } : {}),
    })

    if (accepted.type === 'accepted' && current(scope))
      await store.remove(scope, marked.id, marked.revision)
  }

  return {
    async queue({
      text,
      files,
      conversationId,
      execution,
    }: {
      text: string
      files: OfflineAttachment[]
      conversationId?: string
      execution?: DeliveryExecution
    }) {
      const scope = ports.scope()

      if (!scope || (!text.trim() && !files.length)) return null
      const draft: DeliveryDraft = {
        scope: { ...scope },
        id: id(),
        conversationId: conversationId ?? id(),
        text,
        status: 'waiting',
        revision: 0,
        ...(execution ? { execution: deliveryExecution(execution) } : {}),
        files: files.map((file) => ({
          selection: selectionOnly(file),
          status: 'pending',
        })),
      }

      return (await store.create(scope, draft)) && current(scope) ? draft : null
    },
    async list() {
      const scope = ports.scope()

      if (!scope) return []
      const items = await store.list(scope)

      return current(scope) ? items.filter((item) => sameScope(item.scope, scope)) : []
    },
    async discard(messageId: string) {
      const scope = ports.scope()

      if (!scope) return false
      const items = await store.list(scope)
      const draft = items.find((row) => row.id === messageId && sameScope(row.scope, scope))

      if (
        !draft ||
        !current(scope) ||
        active.has(draft.conversationId) ||
        draft.status !== 'waiting' ||
        draft.files.some((file) => file.status === 'unconfirmed')
      )
        return false

      return await store.remove(scope, messageId, draft.revision)
    },
    cancelFile(messageId: string, uploadId: string) {
      const target = uploads.get(uploadKey(messageId, uploadId))

      if (!target || !current(target.scope) || target.controller.signal.aborted) return false
      target.controller.abort()

      return true
    },
    async reselectFile(messageId: string, uploadId: string, file: OfflineAttachment) {
      const scope = ports.scope()

      if (!scope) return false
      const items = await store.list(scope)
      const draft = items.find((row) => row.id === messageId && sameScope(row.scope, scope))

      if (
        !draft ||
        !current(scope) ||
        active.has(draft.conversationId) ||
        draft.status !== 'waiting' ||
        draft.files.some((entry) => entry.selection.uploadId === file.uploadId)
      )
        return false
      const index = draft.files.findIndex((entry) => entry.selection.uploadId === uploadId)
      const retrying = draft.files[index]

      if (
        !retrying ||
        (retrying.status !== 'changed' && retrying.status !== 'expired') ||
        retrying.selection.sha256 !== file.sha256 ||
        retrying.selection.size !== file.size
      )
        return false

      return (
        (await stage(draft, index, { status: 'pending', selection: selectionOnly(file) })) !== null
      )
    },
    async flush(messageId: string) {
      const scope = ports.scope()

      if (!scope || !online()) return
      const items = await store.list(scope)
      const draft = items.find((row) => row.id === messageId && sameScope(row.scope, scope))

      if (!draft || !current(scope) || active.has(draft.conversationId)) return
      if (items.find((row) => row.conversationId === draft.conversationId)?.id !== messageId) return
      active.add(draft.conversationId)
      try {
        await send(draft)
      } catch {
        // The persisted delivery state, not transport errors, decides whether it can retry.
      } finally {
        active.delete(draft.conversationId)
      }
    },
  }
}
