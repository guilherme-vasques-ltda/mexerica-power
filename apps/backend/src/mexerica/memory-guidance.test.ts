// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { lookupBudget } from '@/lib/claude-code-preview/preview-tools/lookup-budget'

import { buildOwnerIdentityLine, recallAlternatives, skipAutomaticRecall } from './memory-guidance'

test('controlled expansion respects word boundaries and a total budget', () => {
  expect(recallAlternatives('reuniões')).toContain('meeting')
  expect(recallAlternatives('time zone')).toContain('fuso horário')
  expect(recallAlternatives('mydatabase database.db release-notes meeting_42')).toEqual([])
  expect(
    recallAlternatives(
      'guide method instructions frontend review approval billing deploy database',
    ),
  ).toHaveLength(8)
  expect(skipAutomaticRecall('obrigado, e a reunião?')).toBe(false)
})

test('verified identity is opaque and depends on both owner and organization', () => {
  const note = buildOwnerIdentityLine('someone@example.invalid', 'Titanos')

  expect(note).not.toContain('someone@example.invalid')
  expect(note).not.toContain('Titanos')
  expect(note).not.toEqual(buildOwnerIdentityLine('someone@example.invalid', 'Mexerica'))
})

test('one distinct retry following an empty result, isolated by turn', () => {
  expect(lookupBudget('turn1', 'olá')).toBeUndefined()
  lookupBudget('turn1', 'Titanos')!(false)
  lookupBudget('turn1', 'Sprint')!(true)
  expect(lookupBudget('turn1', ' SPRINT ')).toBeUndefined()
  lookupBudget('turn1', 'iteration')!(true)
  expect(lookupBudget('turn1', 'new iteration')).toBeUndefined()
  expect(lookupBudget('turn2', 'iteration')).toBeFunction()
  expect(lookupBudget('turn1', 'contratos')).toBeFunction()
  lookupBudget('other', 'contratos')!(true)
  lookupBudget('other', 'contracts')!(true)
  expect(lookupBudget('other', 'agreements')).toBeUndefined()
  expect(lookupBudget('other', 'Titanos entregas')).toBeFunction()
})
