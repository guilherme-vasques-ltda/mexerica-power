import assert from 'node:assert/strict'
import test from 'node:test'

import {
  addNames,
  addRecipients,
  isAutomatic,
  nameless,
  suggestPeople,
} from './people-from-mail.ts'

import type { MailContact } from './people-from-mail.ts'
import type { Person } from './people.ts'

const to = (address: string, name = '') => ({ name, address })
const sent = (date: string, ...people: ReturnType<typeof to>[]) => ({ from: [], to: people, date })
const person = (id: string, name: string, change: Partial<Person> = {}): Person => ({
  id,
  rev: 1,
  name,
  relation: '',
  notes: '',
  contact: '',
  dates: [],
  routines: [],
  ...change,
})

test('counts each message once per person, whatever the capitals, and keeps the newest date', () => {
  const found = new Map<string, MailContact>()

  addRecipients(
    found,
    [
      sent('2026-12-20T10:00:00Z', to('Ana@loja.invalid', 'Ana Souza'), to('ana@loja.invalid')),
      sent('2026-12-10T10:00:00Z', to('ana@loja.invalid')),
    ],
    [],
  )
  assert.deepEqual(
    [...found.values()],
    [{ address: 'ana@loja.invalid', name: 'Ana Souza', sent: 2, last: '2026-12-20T10:00:00Z' }],
  )
})

test('leaves out the person, automatic senders, lists and one-time addresses', () => {
  const found = new Map<string, MailContact>()

  addRecipients(
    found,
    [
      sent(
        '2026-12-20T10:00:00Z',
        to('eu+compras@casa.invalid'),
        to('no-reply@loja.invalid'),
        to('Nao.Responda@banco.invalid'),
        to('time@googlegroups.com'),
        to('dev@lists.projeto.invalid'),
        to('reply+a1b2@app.invalid'),
        to('0f8fad5b-d9cb-469f-a165-70867728950e@sair.invalid'),
        to('sem-arroba'),
        to('bruno@loja.invalid'),
      ),
    ],
    ['eu@casa.invalid'],
  )
  assert.deepEqual([...found.keys()], ['bruno@loja.invalid'])
  assert.equal(isAutomatic('noreen@loja.invalid'), false)
})

test('a received message names someone already found and never adds anyone', () => {
  const found = new Map<string, MailContact>()

  addRecipients(found, [sent('2026-12-20T10:00:00Z', to('bruno@loja.invalid'))], [])
  assert.equal(nameless(found), true)
  addNames(found, [
    {
      from: [to('Bruno@loja.invalid', 'Bruno Lima'), to('boletim@loja.invalid', 'Boletim')],
      to: [],
      date: '2026-12-21T10:00:00Z',
    },
  ])
  assert.equal(nameless(found), false)
  assert.equal(found.get('bruno@loja.invalid')?.name, 'Bruno Lima')
  assert.equal(found.size, 1)
})

test('the same address is the same person; a name alone is only a doubt', () => {
  const contact = (address: string, name: string, count: number): MailContact => ({
    address,
    name,
    sent: count,
    last: '2026-12-20T10:00:00Z',
  })
  const { suggestions, known } = suggestPeople(
    [
      contact('ana@loja.invalid', 'Ana Souza', 1),
      contact('bruno@novo.invalid', 'Bruno', 2),
      contact('carla@loja.invalid', 'Carla', 3),
      contact('davi@loja.invalid', 'Davi', 4),
      contact('eva@loja.invalid', '', 5),
    ],
    [
      person('a', 'Aninha', { contact: 'ANA@loja.invalid · (11) 91234-5678' }),
      person('b', 'Bruno Lima', { contact: 'bruno@antigo.invalid' }),
      person('c', 'Carla Nunes'),
      person('d', 'Fornecedor', { notes: 'Escrever para davi@loja.invalid.' }),
    ],
  )

  assert.equal(known, 1)
  assert.deepEqual(
    suggestions.map(({ name, maybe, into, sure }) => [name, maybe?.id, into?.id, sure]),
    [
      ['eva', undefined, undefined, false],
      ['Davi', 'd', 'd', true],
      ['Carla', 'c', 'c', false],
      ['Bruno', 'b', undefined, false],
    ],
  )
})

test('two addresses never fill the same empty contact', () => {
  const { suggestions } = suggestPeople(
    ['ana@loja.invalid', 'ana@casa.invalid'].map((address) => ({
      address,
      name: 'Ana',
      sent: 1,
      last: '2026-12-20T10:00:00Z',
    })),
    [person('a', 'Ana Souza')],
  )

  assert.deepEqual(
    suggestions.map(({ into }) => into?.id),
    ['a', undefined],
  )
})

test('an address two people have belongs to the first, also at the end of a sentence', () => {
  const { suggestions } = suggestPeople(
    [{ address: 'ana@loja.invalid', name: '', sent: 1, last: '2026-12-20T10:00:00Z' }],
    [
      person('a', 'Loja', { notes: 'Falar com <ana@loja.invalid>.\nOu com Ana@loja.invalid.' }),
      person('b', 'Ana', { contact: 'ana@loja.invalid' }),
      person('c', 'Outra', { notes: 'mariana@loja.invalid' }),
    ],
  )

  assert.deepEqual(
    suggestions.map(({ into, sure }) => [into?.id, sure]),
    [['a', true]],
  )
})

test('reads what is written about each person once, however many addresses were found', () => {
  let reads = 0
  const people = ['a', 'b', 'c'].map((id) => {
    const one = person(id, `Pessoa ${id}`)

    return Object.defineProperty(one, 'notes', {
      get: () => {
        reads += 1

        return 'Conhecida da feira.'
      },
    })
  })

  suggestPeople(
    Array.from({ length: 50 }, (_, index) => ({
      address: `contato${index}@loja.invalid`,
      name: `Contato ${index}`,
      sent: 1,
      last: '2026-12-20T10:00:00Z',
    })),
    people,
  )
  assert.equal(reads, people.length)
})
