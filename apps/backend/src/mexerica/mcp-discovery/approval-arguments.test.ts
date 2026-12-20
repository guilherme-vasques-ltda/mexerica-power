import { expect, test } from 'bun:test'

import { prepareApprovalArguments } from './approval-arguments'

const encode = (text: string) => new TextEncoder().encode(text)
const fields = new Map([
  ['query', 'string'],
  ['count', 'number'],
] as const)

test('ordinary MCP shows every nested value of the exact argument object', () => {
  const body = '{"filter":{"tags":["abc",1,true,null],"project":{"id":"fixture"}},"count":4}'
  const prepared = prepareApprovalArguments(encode(body), undefined)

  expect(prepared?.visible).toEqual({
    filter: { tags: ['abc', 1, true, null], project: { id: 'fixture' } },
    count: 4,
  })
  expect(prepared?.body).toBe(body)
})

test.each([
  '{"filter":{"headers":{"bearer":"stored-on-server"}}}',
  '{"filter":{"name":"secret-fixture"}}',
  '{"filter":{"duplicate":0,"duplicate":1}}',
  '{"x":[[[[[[[[[["over-deep"]]]]]]]]]]}',
  '{"count":9007199254740993}',
])('ordinary MCP denies the whole input when it cannot safely show %s', (body) => {
  expect(prepareApprovalArguments(encode(body), undefined, ['secret-fixture'])).toBeUndefined()
})

test('the entire model-proposed JSON is visible in the approval material', () => {
  const prepared = prepareApprovalArguments(encode('{"query":"manual","count":2}'), fields)

  expect(prepared?.visible).toEqual({ query: 'manual', count: 2 })
  expect(prepared?.body).toBe('{"query":"manual","count":2}')
})

test.each([
  '{"query":"manual","credential":"fixture-private-value"}',
  '{"query":"first","query":"last"}',
  '{"query":{"nested":"first","nested":"last"}}',
  '{"query":{"nested":"not reviewed"}}',
  '{"query":"bad\\u202eorder"}',
  '{"count":1e500}',
  '{"unexpected":null}',
  '[{"query":"manual"}]',
])('refuses invalid or undisplayable argument JSON: %s', (input) => {
  expect(prepareApprovalArguments(encode(input), fields)).toBeUndefined()
})

test('refuses large arguments rather than approving a truncated value', () => {
  expect(
    prepareApprovalArguments(encode(JSON.stringify({ query: '📚'.repeat(2000) })), fields),
  ).toBeUndefined()
})

test('a credential field remains server-only even if a display list includes it', () => {
  const broad = new Map([...fields, ['accessToken', 'string'] as const])

  expect(
    prepareApprovalArguments(encode('{"accessToken":"fixture-private-value"}'), broad),
  ).toBeUndefined()
})

test('does not put a known protected value in a displayed argument or the upstream body', () => {
  expect(
    prepareApprovalArguments(encode('{"query":"carefully quoted fixture-private-value"}'), fields, [
      'fixture-private-value',
    ]),
  ).toBeUndefined()
})

test.each(['auth', 'bearer', 'pwd', 'session', 'pin'])(
  'refuses a server-only %s field',
  (field) => {
    const broadlyListed = new Map([[field, 'string']] as const)

    expect(
      prepareApprovalArguments(
        encode(JSON.stringify({ [field]: 'fixture-private-value' })),
        broadlyListed,
      ),
    ).toBeUndefined()
  },
)

test.each(['FIXTURE-PRIVATE-VALUE', 'Zml4dHVyZS1wcml2YXRlLXZhbHVl'])(
  'rejects a basic transformed variation of a protected value',
  (value) => {
    expect(
      prepareApprovalArguments(encode(JSON.stringify({ query: value })), fields, [
        'fixture-private-value',
      ]),
    ).toBeUndefined()
  },
)
