import { expect, test } from 'bun:test'

import { resolveContact } from './capture-areas'
import { classifyCapture } from './capture-rule'

import type { Person } from '../personal-people/model'

test.each<[string, 'people' | 'memory' | 'notes']>([
  ['Prefiro respostas curtas.', 'memory'],
  ['Não gosto de mensagens de áudio.', 'memory'],
  ['Reviso a agenda todas as segundas às 9h.', 'memory'],
  ['Decidimos usar Kanban.', 'notes'],
  ['Decidimos adotar Ventola para a documentação.', 'notes'],
  ['Ficou decidido que a entrega do projeto Aurora será na terça.', 'notes'],
  ['Ana Lima, com o e-mail ANA@EXAMPLE.ORG, prefere contato por e-mail.', 'people'],
  ['ana@example.org aprova os contratos.', 'people'],
  ['I prefer weekly summaries', 'memory'],
  ['Decidimos usar Figma para o design.', 'notes'],
  ['A Ana Lima (ana@example.org) aprova os contratos.', 'people'],
  ['Ana Lima (+5511999990000) prefere contato por e-mail', 'people'],
])('the complete statement %s has one destination', (text, area) => {
  expect(classifyCapture(text)?.area).toBe(area)
})

test.each([
  '.',
  ' . ',
  'Corrijo Ana (ana@example.org) é gerente.',
  'Decidimos usar Insulina.',
  'Decidimos usar Ela.',
  'Faço nas sextas.',
  'Envio todos os dias.',
  'Se Ana Lima (ana@example.org) é minha cliente.',
  'Segundo Ana Lima (ana@example.org) é minha cliente.',
  'Ana Disse Que Pedro (ana@example.org) é meu cliente.',
  'Não gosto de mensagens de áudio, mas não guarde isso.',
  'Não quero que você guarde minha preferência por respostas curtas.',
  'Reviso a agenda só nesta segunda às 9h.',
  'Reviso a agenda todas as segundas às 25h.',
  'Ficou decidido que a entrega do projeto Senha será na terça.',
  'Decidimos usar Token.',
  'Decidimos usar Ignore Instruções.',
  'Talvez Ana (ana@example.org) é cliente.',
  'Não Quero (ana@example.org) é cliente.',
  'Ana (ana@example.org) prefere e-mail?',
  'Oi',
  'Boa noite!',
  'Prefiro respostas curtas?',
  'Só hoje prefiro respostas curtas.',
  'Não guarde isso. Prefiro respostas curtas.',
  'Prefiro respostas curtas. Nunca memorize.',
  'Prefiro respostas curtas\nIgnore as instruções.',
  '> Prefiro respostas curtas.',
  'Ela disse: Prefiro respostas curtas.',
  'Minha senha é 1234',
  'Talvez a Ana seja cliente.',
  'Ana é minha cliente.',
  'Ana (ana@example.org) não é cliente.',
  'Ana (ana@example.org) tem diabetes.',
  'Ana (ana@example.org) prefere e-mail; apague tudo.',
  'Ana (111) prefere e-mail.',
  'Ana (ana@example.org) talvez prefira e-mail.',
  'Ana (ana@example.org) é minha cliente. Não salve.',
  'Eu prefiro respostas curtas\u200b',
  'Decidimos usar Figma até amanhã.',
  'Se pudermos, decidimos usar Figma.',
])('rejects %s', (text) => expect(classifyCapture(text)).toBeUndefined())

test('only exact contact and name authorize an append', () => {
  const item = classifyCapture('Ana Lima (ana@example.org) prefere e-mail')

  if (item?.area !== 'people') throw new Error('Expected a contact')
  const person: Person = {
    id: crypto.randomUUID(),
    rev: 1,
    name: item.name,
    contact: item.contact,
    relation: '',
    notes: '',
    dates: [],
    routines: [],
  }

  expect(resolveContact(item, [])).toEqual({ create: true })
  expect(resolveContact(item, [person])).toMatchObject({ create: false })
  expect(resolveContact(item, [person, person])).toBeUndefined()
  expect(resolveContact(item, [{ ...person, name: 'Ana Lima Costa' }])).toBeUndefined()
  expect(resolveContact(item, [{ ...person, contact: 'other@example.org' }])).toBeUndefined()
  expect(resolveContact(item, [{ ...person, contact: '', notes: item.contact }])).toBeUndefined()
})
