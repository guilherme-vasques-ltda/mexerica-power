import { expect, test } from 'bun:test'

import { letter, owner, peer } from './follow-up-fixtures'
import { followUpBody, inspectThread } from './follow-up-policy'

import type { FollowUp } from './follow-up-policy'
import type { GmailMessage } from './gmail-message'

const item: FollowUp = {
  messageId: 'a',
  threadId: 'ab',
  version: 'v',
  consent: 0,
  mode: 'approval',
  reference: '42',
  dueAt: '2027-04-01T17:00:00Z',
  timeZone: 'UTC',
  nextAt: '2027-04-01T17:00:00Z',
}
const result = (mode: FollowUp['mode'], reply?: GmailMessage) =>
  inspectThread({ ...item, mode }, owner, [letter(mode !== 'mine'), ...(reply ? [reply] : [])])
    .state

test('reply, approval and my own sent message are distinct outcomes', () => {
  const read = letter(false, true, 'Vou olhar')

  expect(result('reply', read)).toBe('closed')
  expect(result('approval', read)).toBe('pending')
  expect(result('approval', letter(false, true, 'Aprovo a 42.'))).toBe('closed')
  expect(result('approval', letter(false, true, 'Aprovo a 41.'))).toBe('review')
  expect(result('approval', letter(false, true, 'Não aprovo a 42'))).toBe('review')
  expect(result('approval', letter(false, true, 'Aprovo a 42. Se mudarem o prazo.'))).toBe('review')
  expect(result('mine', letter(true, true, 'Segue a versão final.'))).toBe('closed')
  expect(result('mine', letter(true, true, 'Vou responder depois.'))).toBe('review')
  expect(result('mine', letter(false, true, 'Pode desconsiderar.'))).toBe('closed')
  expect(result('mine', letter(false, true, 'Precisamos até amanhã.'))).toBe('review')
  expect(result('mine')).toBe('pending')
})

test('only direct unquoted replies in the same conversation count', () => {
  const ok = letter(false, true, 'Aprovo a 42')

  expect(result('approval', { ...ok, threadId: 'ff' })).toBe('pending')
  expect(result('approval', letter(false, true, 'Aprovo a 42', 'other@example.org'))).toBe('review')
  for (const text of [
    '> Aprovo a 42',
    'Em 2/3, Ana escreveu:\nAprovo a 42',
    'Vou olhar\n> Aprovo a 42',
  ])
    expect(result('approval', letter(false, true, text))).not.toBe('closed')
  for (const [name, value] of [
    ['Auto-Submitted', 'auto-replied'],
    ['Subject', 'Fwd: Proposta 42'],
    ['In-Reply-To', '<other>'],
  ] as const) {
    const message = letter(false, true, 'Aprovo a 42')

    message.payload?.headers?.unshift({ name, value })
    expect(result('approval', message)).toBe('review')
  }
  expect(inspectThread(item, 'other@example.org', [letter(true)]).state).toBe('unavailable')
  expect(inspectThread(item, owner, []).state).toBe('unavailable')
})

test('explicit sent consent, a time zone, a single reference and no other actions', () => {
  const save = {
    action: 'save',
    mode: 'approval',
    accountId: crypto.randomUUID(),
    messageId: 'a',
    dueAt: item.dueAt,
    timeZone: 'America/Sao_Paulo',
    peer,
    sentConsent: true,
    reference: '42',
  }

  expect(followUpBody.safeParse(save).success).toBe(true)
  for (const wrong of [
    { sentConsent: false },
    { reference: '41 or 42' },
    { timeZone: 'Mars' },
    { send: true },
    { messageId: '../a' },
  ])
    expect(followUpBody.safeParse({ ...save, ...wrong }).success).toBe(false)
})

test('a verified chain settles even if unrelated mail came later', () => {
  const question = letter(true, true, 'Segue a versão atualizada.')
  const response = letter(false, true, 'Aprovo a 42.')

  response.id = 'c'
  response.internalDate = '300'
  response.payload!.headers!.find(({ name }) => name === 'Message-ID')!.value = '<c>'
  response.payload!.headers!.find(({ name }) => name === 'In-Reply-To')!.value = '<b>'
  const later = {
    ...letter(false, true, 'Mais uma dúvida.', 'other@example.org'),
    id: 'd',
    internalDate: '400',
  }

  expect(inspectThread(item, owner, [later, response, question, letter(true)]).state).toBe('closed')
  expect(inspectThread(item, owner, [response, letter(true)]).state).toBe('review')
  expect(result('reply', letter(false, true, 'Novo prazo até amanhã.'))).toBe('review')
})
