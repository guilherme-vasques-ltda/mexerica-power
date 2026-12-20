import { expect, test } from 'bun:test'

const scope = { account: 'member', owner: 'owner', team: 'team', conversation: 'chat' }
const key = '2c22d05d-70c5-4c71-9f08-6176c2a104bb'
const intent = { length: 4, sha256: 'a'.repeat(64) }
const accepted = {
  scope,
  key,
  group: 'first-group',
  part: 'first-part',
  intent,
  expiresAt: 100_000,
  phase: 'pending',
  attempts: 0,
  epoch: 0,
} as const
const supported = { client: 1, server: 1, signedChecksum: true, verifiedRead: true } as const
const current = {
  member: true,
  conversation: true,
  accountActive: true,
  teamActive: true,
  signedIn: true,
}

async function spec() {
  const loaded = await import('./upload-contract').catch(() => null)

  expect(loaded).not.toBeNull()

  return loaded!
}

test('the same create intent reuses one group while changed bytes conflict', async () => {
  const { compareUploadIntent } = await spec()

  expect(compareUploadIntent(accepted, scope, key, intent)).toBe('same')
  expect(compareUploadIntent(accepted, scope, key, { ...intent, sha256: 'b'.repeat(64) })).toBe(
    'conflict',
  )
  expect(compareUploadIntent(accepted, { ...scope, account: 'other' }, key, intent)).toBe(
    'not_found',
  )
})

test('only the pending part of the same group and scope can request a ticket', async () => {
  const { uploadDecision } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 1000,
    caps: supported,
    access: current,
  }

  expect(uploadDecision(accepted, call)).toEqual({
    status: 'sign_once',
    group: accepted.group,
    part: accepted.part,
    ttlMs: 99_000,
  })
  for (const change of [
    { scope: { ...scope, account: 'other' } },
    { scope: { ...scope, owner: 'other' } },
    { scope: { ...scope, team: 'other' } },
    { scope: { ...scope, conversation: 'other' } },
    { group: 'wrong-group' },
    { part: 'wrong-part' },
  ])
    expect(uploadDecision(accepted, { ...call, ...change })).toEqual({ status: 'not_found' })
  expect(uploadDecision({ ...accepted, phase: 'confirmed' }, call)).toEqual({
    status: 'confirmed',
    group: accepted.group,
    part: accepted.part,
  })
})

test('loss of proof, user access, timing or capability cannot create a second PUT', async () => {
  const { uploadDecision } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 1,
    caps: supported,
    access: current,
  }

  for (const caps of [
    { ...supported, client: undefined },
    { ...supported, server: undefined },
    { ...supported, signedChecksum: false },
    { ...supported, verifiedRead: false },
  ])
    expect(uploadDecision(accepted, { ...call, caps })).toEqual({ status: 'unsupported' })
  for (const key of Object.keys(current) as (keyof typeof current)[]) {
    expect(uploadDecision(accepted, { ...call, access: { ...current, [key]: false } })).toEqual({
      status: 'not_found',
    })
  }
  expect(uploadDecision({ ...accepted, phase: 'uncertain' }, call)).toEqual({
    status: 'verify_only',
  })
  expect(uploadDecision({ ...accepted, phase: 'pending', ticketUntil: 80_000 }, call)).toEqual({
    status: 'verify_only',
  })
  expect(uploadDecision(accepted, { ...call, now: accepted.expiresAt })).toEqual({
    status: 'expired',
  })
  expect(uploadDecision({ ...accepted, attempts: 3 }, call)).toEqual({ status: 'limited' })
  expect(uploadDecision({ ...accepted, phase: 'cancelled' }, call)).toEqual({ status: 'not_found' })
})

test('storage proves an exact size and checksum before confirm; absence of proof stays uncertain', async () => {
  const { confirmUpload } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 1000,
    caps: supported,
    access: current,
  }

  expect(confirmUpload(accepted, call, intent)).toBe('confirmed')
  expect(confirmUpload(accepted, call, { length: intent.length })).toBe('uncertain')
  expect(confirmUpload(accepted, call, { ...intent, length: 5 })).toBe('uncertain')
  expect(confirmUpload(accepted, call, { ...intent, sha256: 'b'.repeat(64) })).toBe('uncertain')
  expect(
    confirmUpload(accepted, { ...call, access: { ...current, conversation: false } }, intent),
  ).toBe('not_found')
  expect(confirmUpload(accepted, { ...call, now: accepted.expiresAt }, intent)).toBe('expired')
})

test('tickets expire within fifteen minutes and may not be renewed just because their response was lost', async () => {
  const { uploadDecision } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 1,
    caps: supported,
    access: current,
  }
  const part = { ...accepted, expiresAt: 4_000_000 }

  expect(uploadDecision(part, call)).toMatchObject({ status: 'sign_once', ttlMs: 900_000 })
  expect(uploadDecision({ ...part, phase: 'uncertain' }, { ...call, now: 950_000 })).toEqual({
    status: 'verify_only',
  })
})

test('the recorded reference stays immutable after message acceptance, even when its group expired', async () => {
  const { uploadDecision } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: accepted.expiresAt,
    caps: supported,
    access: current,
  }

  expect(uploadDecision({ ...accepted, phase: 'confirmed', messageAccepted: true }, call)).toEqual({
    status: 'expired_after_acceptance',
  })
  expect(uploadDecision({ ...accepted, phase: 'confirmed' }, call)).toEqual({ status: 'expired' })
  expect(uploadDecision({ ...accepted, messageAccepted: true }, { ...call, now: 1000 })).toEqual({
    status: 'verify_only',
  })
})

test('an expired ticket still requires fresh proof of absence for that exact issuance', async () => {
  const { uploadDecision, resolveUploadTicket } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 4000,
    caps: supported,
    access: current,
  }
  const issued = { ...accepted, attempts: 1, ticketUntil: 3000 }

  expect(uploadDecision(issued, call)).toEqual({ status: 'verify_only' })
  expect(
    resolveUploadTicket(issued, call, { type: 'absent', ticketAttempt: 0, observedAt: 4000 }),
  ).toBeNull()
  expect(
    resolveUploadTicket(issued, call, { type: 'absent', ticketAttempt: 1, observedAt: 2999 }),
  ).toBeNull()
  expect(
    resolveUploadTicket(issued, call, { type: 'unverified', ticketAttempt: 1, observedAt: 4000 }),
  ).toBeNull()
  const checked = resolveUploadTicket(issued, call, {
    type: 'absent',
    ticketAttempt: 1,
    observedAt: 4000,
  })

  expect(checked).toMatchObject({ attempts: 1, phase: 'pending' })
  expect(checked).not.toHaveProperty('ticketUntil')
  expect(uploadDecision(checked!, call)).toMatchObject({ status: 'sign_once' })
})

test('confirmation rejects the wrong scope, upload id, group or part just like issuance', async () => {
  const { resolveUploadTicket } = await spec()
  const call = {
    scope,
    key,
    group: accepted.group,
    part: accepted.part,
    now: 4000,
    caps: supported,
    access: current,
  }
  const issued = { ...accepted, attempts: 1, ticketUntil: 9000 }
  const proof = { type: 'present', ticketAttempt: 1, observedAt: 4000, ...intent } as const

  for (const change of [
    { scope: { ...scope, account: 'other' } },
    { key: 'different' },
    { group: 'different' },
    { part: 'different' },
    { access: { ...current, member: false } },
  ])
    expect(resolveUploadTicket(issued, { ...call, ...change }, proof)).toBeNull()
  expect(resolveUploadTicket(issued, call, proof)).toMatchObject({ phase: 'confirmed' })
})
