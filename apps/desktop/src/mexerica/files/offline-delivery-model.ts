import type { OfflineAttachment } from './offline-outbox.ts'

export type DeliveryScope = { device: string; hub: string; user: string; team: string }
export type StoredUpload = {
  id: string
  uploadId: string
  length: number
  sha256: string
  expiresAt: number
}
type Entry = {
  selection: OfflineAttachment
  status: 'pending' | 'ready' | 'unconfirmed' | 'changed' | 'expired'
  upload?: StoredUpload
}
export type DeliveryDraft = {
  scope: DeliveryScope
  id: string
  conversationId: string
  text: string
  status: 'waiting' | 'unconfirmed'
  revision: number
  files: Entry[]
  execution?: DeliveryExecution
}
type Submission = {
  id: string
  conversationId: string
  text: string
  groups: string[]
  execution?: DeliveryExecution
}
type DeliveryExecution = { runtime: string; model?: string; mode: 'auto' | 'bypass' }

export function deliveryExecution({ runtime, model, mode }: DeliveryExecution): DeliveryExecution {
  return { runtime, ...(model ? { model } : {}), mode }
}
type Receipt = { type: 'accepted'; receipt: string } | { type: 'unknown' | 'not_seen' }
type UploadProbe =
  { type: 'confirmed'; upload: StoredUpload } | { type: 'unknown' | 'retry_authorized' }
type DraftStore = {
  create(scope: DeliveryScope, draft: DeliveryDraft): Promise<boolean>
  list(scope: DeliveryScope): Promise<DeliveryDraft[]>
  replace(scope: DeliveryScope, draft: DeliveryDraft, expectedRevision: number): Promise<boolean>
  remove(scope: DeliveryScope, id: string, expectedRevision: number): Promise<boolean>
}
type DeliveryServer = {
  capabilities(scope: DeliveryScope): Promise<{ uploads?: unknown; receipts?: unknown }>
  verifyLocal(selection: OfflineAttachment): Promise<boolean>
  verifyUpload(
    scope: DeliveryScope,
    conversation: string,
    file: OfflineAttachment,
  ): Promise<UploadProbe>
  transfer(
    scope: DeliveryScope,
    conversation: string,
    file: OfflineAttachment,
    progress: (percent: number) => void,
  ): Promise<StoredUpload>
  receipt(scope: DeliveryScope, conversation: string, id: string): Promise<Receipt>
  submit(scope: DeliveryScope, intent: Submission): Promise<Receipt>
}
export type DeliveryPorts = {
  now: () => number
  online: () => boolean
  scope(): DeliveryScope | null
  id: () => string
  store: DraftStore
  server: DeliveryServer
  progress?(id: string, uploadId: string, percent: number): void
}

const sameScope = (a: DeliveryScope, b: DeliveryScope | null) =>
  b !== null && a.device === b.device && a.hub === b.hub && a.user === b.user && a.team === b.team

const matches = (file: OfflineAttachment, upload: StoredUpload) =>
  upload.uploadId === file.uploadId &&
  upload.length === file.size &&
  upload.sha256 === file.sha256 &&
  Boolean(upload.id)

export function offlineDeliveryModel(ports: DeliveryPorts) {
  const { id, server, store, online, now } = ports
  const active = new Set<string>()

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
    const upload = await server
      .transfer(scope, conversationId, selection, (percent) => {
        if (current(scope) && Number.isFinite(percent))
          ports.progress?.(draft.id, selection.uploadId, Math.max(0, Math.min(100, percent)))
      })
      .catch(() => null)

    return upload ? await confirm(sending, index, selection, upload) : sending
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
        files: files.map(({ path, uploadId, sha256, size, mtimeMs }) => ({
          selection: { path, uploadId, sha256, size, mtimeMs },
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
