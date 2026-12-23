import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError, errorHandler } from '@/lib/errors'

import { handleCatalogDispatchError } from './composio-action-parts'
import { diagnosedCatalogError } from './composio-diagnostics'
import { ERROR_COPY, SUPPORTED_LANGUAGES } from './error-copy'

import type { ComposioConnection } from './composio-connections'

const connection = {
  _id: new ObjectId(),
  toolkit: 'googledrive',
  serviceName: 'Google Drive',
  space: 'personal',
} as unknown as ComposioConnection

const timedOut = () => new AppError(504, 'composio_timeout', 'Composio did not answer in time')

async function answer(error: AppError, language: string) {
  const app = new Hono()

  app.onError(errorHandler)
  app.get('/', () => {
    throw error
  })
  const response = await app.request('/', { headers: { 'Accept-Language': language } })

  return { status: response.status, body: (await response.json()) as { error: AppError } }
}

describe('a connection that fails', () => {
  test.each(['composio_timeout', 'cloudflare_reconnect_required'])(
    '%s has copy in every language, without the provider behind Mexerica Plugins',
    (code) => {
      for (const language of SUPPORTED_LANGUAGES) {
        expect(ERROR_COPY[code]![language]).toBeTruthy()
        expect(ERROR_COPY[code]![language]).not.toContain('Composio')
      }
    },
  )

  test('a timeout reaches the person in their language, without saying nothing happened', async () => {
    const { status, body } = await answer(timedOut(), 'pt-BR')

    expect(status).toBe(503)
    expect(body.error.code).toBe('composio_timeout')
    expect(body.error.message).toBe(ERROR_COPY.composio_timeout!['pt-BR'])
    expect(body.error.message).toContain('pode ter sido feita')
  })

  test('a catalog read that times out keeps its code and says so in the diagnostic', () => {
    const error = diagnosedCatalogError(timedOut(), connection, 'pt-BR') as AppError

    expect(error.code).toBe('composio_timeout')
    expect(error.details).toMatchObject({
      connectorDiagnostic: {
        category: 'unreachable',
        userMessage: ERROR_COPY.composio_timeout!['pt-BR'],
      },
    })
  })

  test('a catalog write that times out is still "may have run"', () => {
    expect(() =>
      handleCatalogDispatchError(
        timedOut(),
        { effects: ['create'], verified: true },
        connection,
        'GOOGLEDRIVE_CREATE_FILE',
      ),
    ).toThrow(expect.objectContaining({ code: 'composio_outcome_unknown' }))
  })

  test('a revoked Cloudflare grant asks for a reconnect in the person’s language', async () => {
    const { status, body } = await answer(
      new AppError(409, 'cloudflare_reconnect_required', 'reconnect'),
      'pt-BR',
    )

    expect(status).toBe(409)
    expect(body.error.message).toContain('Reconecte a conta do Cloudflare')
  })
})
