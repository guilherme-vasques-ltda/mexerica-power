import { expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { assertModelAllowed } from './delegation-model'

test('an explicit model outside the allowed list is refused before delegation', () => {
  let error: unknown

  try {
    assertModelAllowed('pt-BR', 'Contratos', ['haiku', 'sonnet'], 'opus')
  } catch (caught) {
    error = caught
  }
  expect(error).toBeInstanceOf(AppError)
  expect(error).toMatchObject({
    code: 'berga_route_refused',
    details: { reason: 'model_not_allowed' },
  })
  expect((error as Error).message).toContain('haiku, sonnet')
})

test('an allowed model, an unset model and an empty rule pass', () => {
  expect(() => assertModelAllowed('en', 'Contracts', ['haiku', 'sonnet'], 'sonnet')).not.toThrow()
  expect(() => assertModelAllowed('en', 'Contracts', ['haiku'], undefined)).not.toThrow()
  expect(() => assertModelAllowed('en', 'Contracts', undefined, 'opus')).not.toThrow()
})
