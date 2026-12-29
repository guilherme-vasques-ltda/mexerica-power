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

test('later retractions and interleaved unquoted corrections block approval', () => {
  const yes = letter(false, true, 'Aprovo a 42.')
  const no = letter(false, true, 'Retiro minha aprovação da proposta 42.')

  no.id = 'c'
  no.internalDate = '300'
  no.payload!.headers!.find(({ name }) => name === 'Message-ID')!.value = '<c>'
  no.payload!.headers!.find(({ name }) => name === 'In-Reply-To')!.value = '<b>'
  expect(inspectThread(item, owner, [letter(true), yes, no]).state).toBe('review')
  expect(
    result('approval', letter(false, true, 'Aprovo a 42.\n> Histórico\nRetifico, não aprovo.')),
  ).toBe('review')
  expect(result('approval', letter(false, true, 'Aprovo a 42.\n> Histórico'))).toBe('closed')
  expect(result('approval', letter(false, true, 'Pode desconsiderar.'))).toBe('review')
})

test('promised responses and date changes in either direction ask for review', () => {
  for (const text of [
    'Recebi, respondo amanhã.',
    'Obrigada, confirmo mais tarde.',
    'Can I send it tomorrow?',
    'Recebi, estou verificando.',
    'Estou preparando a resposta.',
    'Já te retorno.',
    'Te mando na sexta.',
    'Respondo assim que possível.',
    'Encaminho amanhã.',
  ])
    expect(result('mine', letter(true, true, text))).toBe('review')

  expect(result('reply', letter(false, true, 'Mudei o prazo para segunda.'))).toBe('review')
  expect(result('mine', letter(false, true, 'Podemos passar para segunda?'))).toBe('review')
  expect(result('reply', letter(false, true, 'The deadline was moved to Monday.'))).toBe('review')
  expect(result('reply', letter(false, true, 'Vou olhar.'))).toBe('closed')
  expect(result('approval', letter(false, true, 'Vou olhar.'))).toBe('pending')
})

test('a confirmed deadline marker does not hide a later change', () => {
  const first = letter(false, true, 'Mudei o prazo para segunda.')
  const later = letter(false, true, 'A entrega passou para terça.')

  later.id = 'c'
  later.internalDate = '300'
  later.payload!.headers!.find(({ name }) => name === 'Message-ID')!.value = '<c>'
  later.payload!.headers!.find(({ name }) => name === 'In-Reply-To')!.value = '<b>'
  expect(inspectThread(item, owner, [letter(true), first])).toEqual({
    state: 'review',
    deadlineEvidence: ['b'],
  })
  const accepted = { ...item, acceptedDeadlines: ['b'] }

  expect(inspectThread(accepted, owner, [letter(true), first]).state).toBe('pending')
  expect(inspectThread(accepted, owner, [letter(true), first, later])).toEqual({
    state: 'review',
    deadlineEvidence: ['c'],
  })
})

test('quoted history after a reply header cannot hide a correction or supply approval', () => {
  const header = 'Em 2/3, Ana escreveu:'

  expect(
    result(
      'approval',
      letter(false, true, `Aprovo a 42.\n${header}\n> Histórico\nRetifico, não aprovo.`),
    ),
  ).toBe('review')
  expect(result('approval', letter(false, true, `Aprovo a 42.\n${header}\n> Histórico`))).toBe(
    'closed',
  )
  expect(result('approval', letter(false, true, `${header}\n> Aprovo a 42.`))).toBe('review')
})

test('partial deliveries and requests to postpone a deadline stay open for review', () => {
  expect(
    result('mine', letter(true, true, 'Segue a primeira parte, envio o restante na sexta.')),
  ).toBe('review')
  expect(result('mine', letter(true, true, 'Segue o restante do material.'))).toBe('closed')
  for (const mode of ['reply', 'mine'] as const)
    expect(result(mode, letter(false, true, 'Podemos adiar para segunda?'))).toBe('review')
})
