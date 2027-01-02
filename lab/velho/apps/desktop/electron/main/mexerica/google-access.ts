import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../shared/mexerica/google-access.ts'

import {
  makeRecord,
  parseBilling,
  parseCredentialProject,
  parseDeclaration,
  parseRecord,
  parseRevocation,
  rejected,
} from './google-access-record.ts'

import type { GoogleAccessView } from '../../../shared/mexerica/google-access.ts'
import type { KeyStore } from './compatible-connection.ts'
import type { BillingRecord, GoogleRecord } from './google-access-record.ts'

export type GoogleAccessContext = {
  owner: string
  server: string
  teamId: string
  guard: () => void
}
export type GoogleAccessConnection = { deviceScope: string; connectionRevision: string }
type Target = {
  context: GoogleAccessContext
  connectionId: string
  connection: GoogleAccessConnection
  payerScope: string
  key: string
}
type Settings = {
  store: KeyStore
  currentConnection: (
    context: GoogleAccessContext,
    connectionId: string,
  ) => Promise<GoogleAccessConnection | null>
  verifyBilling?: (input: {
    projectId: string
    connectionId: string
    connection: GoogleAccessConnection
    context: GoogleAccessContext
  }) => Promise<Readonly<{ projectId: string; state: 'active' | 'inactive' }> | undefined>
  now?: () => number
}
type Declared = Extract<GoogleRecord, { status: 'declared' }>
type Paid = Extract<GoogleAccessView['billing'], 'declared-active' | 'verified-active'>

const verifiedForMs = 5 * 60_000
const id = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const recordKey = (kind: string, ...parts: string[]) =>
  `mexerica.google-access.v1.${kind}.${id(...parts)}`

function viewRevision(target: Target, record?: GoogleRecord) {
  return id(
    target.key,
    target.connection.connectionRevision,
    GOOGLE_ACCESS_TERMS_VERSION,
    record?.revision ?? '',
  )
}

function closed(status: GoogleAccessView['status'], revision?: string): GoogleAccessView {
  return {
    status,
    ...(revision && { revision }),
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    billing: 'unknown',
    privateAllowed: false,
  }
}

function currentBilling(
  proof: BillingRecord | undefined,
  credential: string,
  now: number,
  entry: Declared,
): GoogleAccessView['billing'] {
  if (proof?.state === 'inactive') return 'verified-inactive'
  if (
    proof?.state === 'active' &&
    proof.credential === credential &&
    proof.checkedAt <= now &&
    now - proof.checkedAt < verifiedForMs
  )
    return 'verified-active'

  return entry.billingActive === true ? 'declared-active' : 'unknown'
}

function ready(billing: GoogleAccessView['billing']): billing is Paid {
  return billing === 'verified-active' || billing === 'declared-active'
}

export function createGoogleAccess({
  store,
  currentConnection,
  verifyBilling,
  now = Date.now,
}: Settings) {
  let queue: Promise<unknown> = Promise.resolve()

  function serialize<T>(run: () => Promise<T>) {
    const next = queue.then(run)

    queue = next.catch(() => null)

    return next
  }

  async function bind(context: GoogleAccessContext, connectionId: string): Promise<Target | null> {
    context.guard()
    const connection = await currentConnection(context, connectionId)

    context.guard()
    if (!connection) return null
    const { deviceScope } = connection
    const payerScope = id(context.owner, context.server, deviceScope)

    return {
      context,
      connectionId,
      connection: { ...connection },
      payerScope,
      key: recordKey('declaration', payerScope, context.teamId, connectionId),
    }
  }

  async function requireCurrent(target: Target) {
    const { context, connection, connectionId } = target
    const latest = await currentConnection(context, connectionId)

    context.guard()
    if (!isDeepStrictEqual(latest, connection)) throw rejected()
  }

  async function verifiedBilling(target: Target, entry: Declared) {
    const { payerScope, connectionId, connection, context } = target
    const key = recordKey('billing', payerScope, entry.projectId)
    const credential = id(connectionId, connection.connectionRevision)
    let proof = parseBilling(await store.get(key))

    await requireCurrent(target)
    const observed = await verifyBilling?.({
      projectId: entry.projectId,
      connectionId,
      connection,
      context,
    }).catch(() => null)

    await requireCurrent(target)
    if (observed?.projectId === entry.projectId) {
      proof = { credential, state: observed.state, checkedAt: now() }
      await store.set(key, JSON.stringify({ version: 1, ...proof }))
      await requireCurrent(target)
    }

    return currentBilling(proof, credential, now(), entry)
  }

  async function bindProject(target: Target, projectId: string, canWrite: boolean) {
    const {
      payerScope,
      connectionId,
      connection: { connectionRevision },
    } = target
    const key = recordKey('credential-project', payerScope, connectionId)
    const project = id(payerScope, projectId)
    const previous = parseCredentialProject(await store.get(key))

    await requireCurrent(target)
    if (previous?.credentialRevision === connectionRevision) {
      if (previous.project !== project) throw rejected()

      return
    }
    if (!canWrite) throw rejected()
    await store.set(
      key,
      JSON.stringify({ version: 1, credentialRevision: connectionRevision, project }),
    )
    await requireCurrent(target)
  }

  async function inspect(target: Target, record?: GoogleRecord): Promise<GoogleAccessView> {
    await requireCurrent(target)
    const revision = viewRevision(target, record)

    if (!record) return closed('missing', revision)
    if (
      record.credentialRevision !== target.connection.connectionRevision ||
      record.termsVersion !== GOOGLE_ACCESS_TERMS_VERSION
    )
      return closed('outdated', revision)
    if (record.status === 'revoked') return { ...closed('revoked', revision), revokedAt: record.at }
    await bindProject(target, record.projectId, false)
    const billing = await verifiedBilling(target, record)

    return {
      ...closed('declared', revision),
      declaredAt: record.at,
      billing,
      privateAllowed: ready(billing),
    }
  }

  async function mutate(
    context: GoogleAccessContext,
    connectionId: string,
    intent: 'declare' | 'revoke',
    input: unknown,
  ) {
    const declaration = intent === 'declare' ? parseDeclaration(input) : undefined
    const expected = declaration?.revision ?? parseRevocation(input)
    const target = await bind(context, connectionId)

    if (!target) return closed('unavailable')
    const previous = parseRecord(await store.get(target.key))
    const revision = viewRevision(target, previous)

    await requireCurrent(target)
    if (expected !== revision) return closed('outdated', revision)
    if (declaration) await bindProject(target, declaration.projectId, true)
    const record = makeRecord(target.connection.connectionRevision, now(), declaration)

    await store.set(target.key, JSON.stringify(record))

    return inspect(target, record)
  }

  return {
    read: (context: GoogleAccessContext, connectionId: string) =>
      serialize(async () => {
        const target = await bind(context, connectionId)

        return target
          ? inspect(target, parseRecord(await store.get(target.key)))
          : closed('unavailable')
      }),
    declare: (context: GoogleAccessContext, connectionId: string, input: unknown) =>
      serialize(() => mutate(context, connectionId, 'declare', input)),
    revoke: (context: GoogleAccessContext, connectionId: string, input: unknown) =>
      serialize(() => mutate(context, connectionId, 'revoke', input)),
    authority: (context: GoogleAccessContext, connectionId: string) =>
      serialize(async () => {
        const target = await bind(context, connectionId)

        if (!target) return null
        const entry = parseRecord(await store.get(target.key))
        const view = await inspect(target, entry)

        if (entry?.status !== 'declared' || !ready(view.billing)) return null

        return {
          projectId: entry.projectId,
          countryCode: entry.countryCode,
          credentialRevision: entry.credentialRevision,
          termsRevision: entry.revision,
          termsVersion: entry.termsVersion,
          billing: view.billing,
        }
      }),
  }
}
