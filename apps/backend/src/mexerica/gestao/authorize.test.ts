import { describe, expect, test } from 'bun:test'

import { allows, authorizeGestao } from './authorize'
import { KEYS, NOW, SETTINGS, operatorProof, serviceProof } from './test-support'

import type { OperatorIdentity } from './access-proof'
import type { ActiveOperator } from './operators'

const grants: Record<string, ActiveOperator> = {
  'idp-owner': { id: 'op-owner', role: 'owner' },
  'idp-viewer': { id: 'op-viewer', role: 'viewer' },
}
const asked: OperatorIdentity[] = []
const findOperator = (identity: OperatorIdentity) => {
  asked.push(identity)

  return Promise.resolve(
    identity.issuer === SETTINGS.issuer ? (grants[identity.subject] ?? null) : null,
  )
}
const deps = { keys: KEYS, now: NOW, findOperator }

describe('authorizeGestao', () => {
  test('an operator with a grant, through the Worker, gets their role’s capabilities', async () => {
    const decision = await authorizeGestao(
      { operator: await operatorProof('idp-owner'), service: await serviceProof() },
      SETTINGS,
      deps,
    )

    expect(decision).toMatchObject({ ok: true, operator: grants['idp-owner'] })
    expect(allows(decision, 'audit.read')).toBe(true)
  })

  test('a viewer cannot read what their role does not hold', async () => {
    const decision = await authorizeGestao(
      { operator: await operatorProof('idp-viewer'), service: await serviceProof() },
      SETTINGS,
      deps,
    )

    expect(allows(decision, 'accounts.read')).toBe(true)
    expect(allows(decision, 'audit.read')).toBe(false)
  })

  test('a person Access lets in, with no grant on this server, is refused', async () => {
    expect(
      await authorizeGestao(
        { operator: await operatorProof('idp-unknown'), service: await serviceProof() },
        SETTINGS,
        deps,
      ),
    ).toEqual({ ok: false, status: 403, reason: 'no-grant' })
  })

  test('a call that skipped the Worker is refused before the operator is looked up', async () => {
    asked.length = 0
    const decision = await authorizeGestao(
      { operator: await operatorProof('idp-owner') },
      SETTINGS,
      deps,
    )

    expect(decision).toEqual({ ok: false, status: 403, reason: 'service-missing' })
    expect(asked).toEqual([])
  })

  test('the Worker alone, with no operator, is refused', async () => {
    expect(await authorizeGestao({ service: await serviceProof() }, SETTINGS, deps)).toEqual({
      ok: false,
      status: 401,
      reason: 'operator-missing',
    })
  })

  test('with the Access settings incomplete, everything is refused', async () => {
    const decision = await authorizeGestao(
      { operator: await operatorProof('idp-owner'), service: await serviceProof() },
      null,
      deps,
    )

    expect(decision).toEqual({ ok: false, status: 403, reason: 'not-configured' })
    expect(allows(decision, 'self.read')).toBe(false)
  })
})
