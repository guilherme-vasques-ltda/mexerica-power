import { expect, test } from 'bun:test'

import { parseCloudAudienceSelection, parseCloudReserveRequest } from './customer-input'

test('cloud audience and people accept only supported whole-number selections', () => {
  expect(parseCloudAudienceSelection('personal', '1')).toEqual({ audience: 'personal', people: 1 })
  expect(parseCloudAudienceSelection('business', 2)).toEqual({ audience: 'business', people: 2 })

  for (const audience of ['unknown', null, 1])
    expect(() => parseCloudAudienceSelection(audience, 1)).toThrow('Unsupported audience')
  for (const people of [0, -1, 1.5, 'not-a-number', undefined])
    expect(() => parseCloudAudienceSelection('business', people)).toThrow('whole positive number')
  expect(() => parseCloudAudienceSelection('personal', 2)).toThrow('supports one person')
})

test('a reserve request rejects browser-supplied commercial identifiers', () => {
  const request = {
    audience: 'business',
    people: 2,
    interval: 'month',
    attemptKey: 'attempt-one',
    returnTo: 'web',
    revision: '9',
    currency: 'BRL',
    amountMinor: 42,
    units: 1,
  } as const

  expect(parseCloudReserveRequest(request)).toEqual(request)
  expect(() => parseCloudReserveRequest({ ...request, planId: 'browser-plan' })).toThrow(
    'Invalid cloud purchase request',
  )
  expect(() => parseCloudReserveRequest({ ...request, returnTo: 'https://example.test' })).toThrow(
    'Invalid cloud purchase request',
  )
})
