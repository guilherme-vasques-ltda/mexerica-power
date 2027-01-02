import { createHash, randomUUID } from 'node:crypto'

import { credentialServices } from '../../../../../../../brand/credential-services.ts'
import { record } from '../../../../../shared/mexerica/json-shape.ts'
import { keychainFor, secureStorageEnabled } from '../../../../auth/token-store.ts'
import { nativeOutputGuard } from '../native-output-guard.ts'

import type {
  MetaPdfConnectionView,
  MetaPdfIssue,
} from '../../../../../shared/mexerica/meta-pdf.ts'
import type { TokenStore } from '../../../../auth/token-store.ts'

export type MetaPdfScope = Readonly<{ server: string; userId: string; teamId: string }>
export type MetaPdfAccount = MetaPdfScope & { check: () => void; signal: AbortSignal }
type Credential = { key: string; payerLabel: string; revision: string }

export class MetaPdfError extends Error {
  readonly code: MetaPdfIssue

  constructor(code: MetaPdfIssue) {
    super(code)
    this.code = code
  }
}

export const metaPdfError = (code: MetaPdfIssue) => new MetaPdfError(code)

export function checkAccount(context: MetaPdfAccount) {
  if (context.signal.aborted) throw metaPdfError('cancelled')
  if (!context.server || !context.userId || !context.teamId) throw metaPdfError('unavailable')
  try {
    context.check()
  } catch {
    throw metaPdfError('unavailable')
  }
}

const accountId = (scope: MetaPdfScope) =>
  createHash('sha256')
    .update(JSON.stringify(['meta-pdf', scope.server, scope.userId, scope.teamId]))
    .digest('hex')
const validKey = (key: unknown): key is string =>
  typeof key === 'string' && /^[\x21-\x7e]{16,512}$/u.test(key)
const validLabel = (label: unknown): label is string =>
  typeof label === 'string' &&
  Boolean(label.trim()) &&
  label.length <= 80 &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(label)

export function createMetaPdfConnection({
  store,
  available,
}: {
  store: TokenStore
  available: () => boolean
}) {
  const listeners = new Map<string, Set<() => void>>()
  const changing = new Set<string>()
  let tail: Promise<unknown> = Promise.resolve()

  function serialize<T>(work: () => Promise<T>) {
    const result = tail.then(work)

    tail = result.then(
      () => null,
      () => null,
    )

    return result
  }

  async function mutate(id: string, change: () => Promise<void>) {
    changing.add(id)
    try {
      for (const invalidate of listeners.get(id) ?? []) invalidate()
      await change()
    } catch {
      throw metaPdfError('unavailable')
    } finally {
      changing.delete(id)
    }
  }

  async function credential(context: MetaPdfAccount): Promise<Credential | null> {
    checkAccount(context)
    const id = accountId(context)

    if (!available() || changing.has(id)) throw metaPdfError('unavailable')
    const raw = await store.get(id).catch(() => {
      throw metaPdfError('unavailable')
    })

    checkAccount(context)
    if (accountId(context) !== id || changing.has(id)) throw metaPdfError('unavailable')
    if (raw === null) return null
    try {
      const row = record(JSON.parse(raw))

      if (
        validKey(row?.key) &&
        validLabel(row.payerLabel) &&
        typeof row.revision === 'string' &&
        row.revision.length === 36 &&
        !nativeOutputGuard(row.key)(row.payerLabel)
      )
        return { key: row.key, payerLabel: row.payerLabel, revision: row.revision }
    } catch {
      throw metaPdfError('unavailable')
    }
    throw metaPdfError('unavailable')
  }

  function watch(context: MetaPdfAccount, invalidate: () => void) {
    const id = accountId(context)
    const forAccount = listeners.get(id) ?? new Set<() => void>()

    listeners.set(id, forAccount)
    forAccount.add(invalidate)

    return () => {
      forAccount.delete(invalidate)
      if (!forAccount.size) listeners.delete(id)
    }
  }

  return {
    credential,
    watch,
    async read(context: MetaPdfAccount): Promise<MetaPdfConnectionView> {
      try {
        const row = await credential(context)

        return row
          ? { status: 'configured', revision: row.revision, payerLabel: row.payerLabel }
          : { status: 'missing' }
      } catch {
        return { status: 'unavailable' }
      }
    },
    async connect(
      context: MetaPdfAccount,
      input: { key: string; payerLabel: string },
      confirm: (payerLabel: string, signal: AbortSignal) => Promise<unknown>,
    ): Promise<Extract<MetaPdfConnectionView, { status: 'configured' }>> {
      const { key, payerLabel } = input

      if (!validKey(key) || !validLabel(payerLabel) || nativeOutputGuard(key)(payerLabel))
        throw metaPdfError('unavailable')
      const id = accountId(context)
      const previous = await credential(context)
      const label = payerLabel.trim()

      if ((await confirm(label, context.signal).catch(() => false)) !== true)
        throw metaPdfError('consent_required')

      return serialize(async () => {
        if (
          accountId(context) !== id ||
          (await credential(context))?.revision !== previous?.revision
        )
          throw metaPdfError('unavailable')
        const revision = randomUUID()

        await mutate(id, () => store.set(id, JSON.stringify({ key, payerLabel: label, revision })))
        checkAccount(context)

        return { status: 'configured', revision, payerLabel: label }
      })
    },
    revoke(context: MetaPdfAccount, revision: string) {
      return serialize(async () => {
        const current = await credential(context)

        if (typeof revision !== 'string' || current?.revision !== revision)
          throw metaPdfError('unavailable')
        const id = accountId(context)

        await mutate(id, () => store.delete(id))
      })
    },
  }
}

export type MetaPdfConnection = ReturnType<typeof createMetaPdfConnection>

export const createLocalMetaPdfConnection = () =>
  createMetaPdfConnection({
    store: keychainFor(`${credentialServices.provider}.meta-pdf`),
    available: secureStorageEnabled,
  })
