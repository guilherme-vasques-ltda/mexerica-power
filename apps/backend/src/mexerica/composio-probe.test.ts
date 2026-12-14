import { expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { catalogDiagnostic, probeCatalogAccount } from './composio-diagnostics'

import type { ComposioConnection, Request } from './composio-connections'

const row = {
  _id: new ObjectId(),
  toolkit: 'notion',
  serviceName: 'Notion',
  status: 'active',
  composioAccountId: 'fake-account',
  composioUserId: 'fake-owner',
  authConfigId: 'fake-config',
} as ComposioConnection

test('only checks the saved account with GET; provider gateway auth is not user login', async () => {
  const request = mock(async () => {
    throw new AppError(502, 'composio_request_failed', 'private-marker', { upstreamStatus: 401 })
  })
  const result = await probeCatalogAccount(row, 'pt-BR', request)

  expect(request).toHaveBeenCalledWith('GET', '/connected_accounts/fake-account')
  expect(result).toMatchObject({
    status: 'unavailable',
    connectorDiagnostic: { httpStatus: 401, category: 'misconfigured', reconnectable: false },
  })
  expect(JSON.stringify(result)).not.toContain('private-marker')
})

test('a verified inactive own account can reconnect in place', async () => {
  const request: Request = async <T>() =>
    ({
      status: 'EXPIRED',
      user_id: row.composioUserId,
      toolkit: { slug: row.toolkit },
      auth_config: { id: row.authConfigId },
    }) as T

  expect(await probeCatalogAccount(row, 'pt-BR', request)).toMatchObject({
    status: 'unavailable',
    toolkit: 'notion',
    connectorDiagnostic: { category: 'auth_expired', reconnectable: true },
  })
})

test('a shared failure names the app and category without handing out its id or offering a probe', () => {
  const shared = { ...row, space: 'team' as const, status: 'needs_reconnect' as const }
  const diagnostic = catalogDiagnostic(shared, { category: 'auth_expired' }, 'pt-BR')

  expect(diagnostic).toMatchObject({
    appName: 'Notion',
    shared: true,
    category: 'auth_expired',
    reconnectable: false,
    retryable: false,
  })
  expect(diagnostic).not.toHaveProperty('connectionId')
})
