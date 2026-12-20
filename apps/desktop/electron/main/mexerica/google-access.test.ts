import assert from 'node:assert/strict'
import { test } from 'node:test'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../shared/mexerica/google-access.ts'

import { createGoogleAccess } from './google-access.ts'

import type {
  GoogleAccessDeclaration,
  GoogleAccessView,
} from '../../../shared/mexerica/google-access.ts'

const connectionId = 'fixture-connection'
const context = { owner: 'person', server: 'api', teamId: 'team', guard: () => true }
const now = Date.parse('2026-12-20T12:00:00Z')

function revision(view: GoogleAccessView) {
  assert.ok(view.revision)

  return view.revision
}

function declaration(
  view: GoogleAccessView,
  fields?: Partial<GoogleAccessDeclaration>,
): GoogleAccessDeclaration {
  return {
    revision: revision(view),
    termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
    projectId: 'fixture-project',
    countryCode: 'BR',
    professional: true,
    adult: true,
    regionEligible: true,
    billingActive: true,
    ...fields,
  }
}

function fixture() {
  const entries = new Map<string, string>()
  let connectionRevision = 'credential-1'
  let billing: 'active' | 'inactive' | undefined
  let unavailable = false
  let observed = now
  const access = createGoogleAccess({
    store: {
      get: async (key) => entries.get(key) ?? null,
      set: async (key, value) => {
        entries.set(key, value)
      },
      delete: async (key) => entries.delete(key),
    },
    currentConnection: async () =>
      unavailable ? null : { deviceScope: 'device', connectionRevision },
    verifyBilling: async ({ projectId }) => billing && { projectId, state: billing },
    now: () => observed,
  })

  return {
    access,
    entries,
    rotate: () => {
      connectionRevision += '-rotated'
    },
    verifyAs: (state: typeof billing) => {
      billing = state
    },
    unplug: () => {
      unavailable = true
    },
    advance: (ms: number) => {
      observed += ms
    },
  }
}

test('declares and revokes minimal information for this person, team, project and credential', async () => {
  const { access, entries } = fixture()
  const empty = await access.read(context, connectionId)

  assert.equal(empty.status, 'missing')
  assert.equal(empty.privateAllowed, false)
  const declared = await access.declare(context, connectionId, declaration(empty))

  assert.equal(declared.status, 'declared')
  assert.equal(declared.declaredAt, new Date(now).toISOString())
  assert.equal(declared.billing, 'declared-active')
  assert.equal(declared.privateAllowed, true)
  assert.equal((await access.authority(context, connectionId))?.projectId, 'fixture-project')
  for (const other of [
    { ...context, owner: 'other-person' },
    { ...context, teamId: 'other-team' },
    { ...context, server: 'other-api' },
  ])
    assert.equal((await access.read(other, connectionId)).privateAllowed, false)
  const otherTeam = { ...context, teamId: 'other-team' }

  assert.equal(
    (await access.declare(otherTeam, connectionId, declaration(declared))).status,
    'outdated',
  )
  assert.equal(
    (await access.revoke(otherTeam, connectionId, { revision: revision(declared) })).status,
    'outdated',
  )
  assert.equal((await access.read(context, connectionId)).privateAllowed, true)
  assert.equal((await access.read(context, 'other-connection')).privateAllowed, false)
  const revoked = await access.revoke(context, connectionId, { revision: revision(declared) })

  assert.equal(revoked.status, 'revoked')
  assert.equal(revoked.revokedAt, new Date(now).toISOString())
  assert.equal(revoked.privateAllowed, false)
  assert.equal(await access.authority(context, connectionId), null)
  assert.equal(
    [...entries.values()].some((value) => value.includes('fixture-project')),
    false,
  )
  assert.equal((await access.declare(context, connectionId, declaration(empty))).status, 'outdated')
})

test('rotation, disconnected bindings and invalid declarations never give permission', async () => {
  const { access, rotate, unplug } = fixture()
  const empty = await access.read(context, connectionId)

  await assert.rejects(
    access.declare(context, connectionId, { ...declaration(empty), adult: false }),
  )
  await assert.rejects(
    access.declare(context, connectionId, declaration(empty, { countryCode: 'ZZ' })),
  )
  await assert.rejects(
    access.declare(context, connectionId, declaration(empty, { termsVersion: '0' })),
  )
  await access.declare(context, connectionId, declaration(empty))
  const saved = await access.read(context, connectionId)

  rotate()
  assert.equal((await access.read(context, connectionId)).status, 'outdated')
  assert.equal(
    (await access.declare(context, connectionId, declaration(saved))).privateAllowed,
    false,
  )
  assert.equal(
    (await access.revoke(context, connectionId, { revision: revision(saved) })).status,
    'outdated',
  )
  unplug()
  assert.equal((await access.read(context, connectionId)).status, 'unavailable')
})

test('unavailable billing allows an explicit declaration, but confirmed inactivity survives revocation and rotation', async () => {
  const { access, verifyAs, rotate } = fixture()
  const read = () => access.read(context, connectionId)
  const declare = async (fields?: Partial<GoogleAccessDeclaration>) =>
    access.declare(context, connectionId, declaration(await read(), fields))

  const unknown = await declare({ billingActive: undefined })

  assert.equal(unknown.billing, 'unknown')
  assert.equal(unknown.privateAllowed, false)
  verifyAs('inactive')
  const inactive = await declare({ billingActive: true })

  assert.equal(inactive.billing, 'verified-inactive')
  assert.equal(inactive.privateAllowed, false)
  await access.revoke(context, connectionId, { revision: revision(inactive) })
  verifyAs(undefined)
  await assert.rejects(declare({ projectId: 'different-project', billingActive: true }))
  const otherTeam = { ...context, teamId: 'another-team' }
  const another = await access.declare(
    otherTeam,
    connectionId,
    declaration(await access.read(otherTeam, connectionId)),
  )

  assert.equal(another.billing, 'verified-inactive')
  assert.equal(another.privateAllowed, false)
  rotate()
  assert.equal((await declare({ billingActive: true })).billing, 'verified-inactive')
  verifyAs('active')
  const active = await read()

  assert.equal(active.billing, 'verified-active')
  assert.equal(active.privateAllowed, true)
})

test('stale verified-active billing is not positive evidence for a replacement credential', async () => {
  const { access, verifyAs, rotate, advance } = fixture()
  const read = () => access.read(context, connectionId)
  const declareWithoutAttestation = async () =>
    access.declare(context, connectionId, declaration(await read(), { billingActive: undefined }))

  verifyAs('active')
  assert.equal((await declareWithoutAttestation()).billing, 'verified-active')
  verifyAs(undefined)
  assert.equal((await read()).billing, 'verified-active')
  advance(86_400_000)
  assert.equal((await read()).billing, 'unknown')
  rotate()
  assert.equal((await declareWithoutAttestation()).privateAllowed, false)
})
