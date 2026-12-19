import { describe, expect, test } from 'bun:test'

import { accountLanguage, fillTemplate, pushCopy, pushTemplate } from './push-copy'

describe('push templates (MEP-402)', () => {
  test('presence and sign-out pushes read in the person language', () => {
    expect(fillTemplate(pushTemplate('pt-BR', 'presenceOfflineTitle'), { device: 'MacBook' })).toBe(
      'MacBook ficou offline',
    )
    expect(fillTemplate(pushTemplate('pt-BR', 'signedOutBodySome'), { count: 3 })).toBe(
      '3 conversas nele não rodam até você entrar de novo em Configurações → Computadores.',
    )
    expect(pushTemplate('pt-BR', 'botSignedOutTitle')).toBe('Bot sem login')
  })

  test('a value is placed once, never read again as a placeholder', () => {
    expect(fillTemplate('{name} on {date}', { name: 'A {date} {outro}', date: 'D' })).toBe(
      'A {date} {outro} on D',
    )
    expect(fillTemplate('{name} {missing}', { name: 'x' })).toBe('x {missing}')
  })

  test('unknown language falls back to English', () => {
    expect(pushTemplate('de-DE', 'triggerPausedTitle')).toBe('Trigger paused')
    expect(pushTemplate(null, 'skillPackTitle')).toBe('Skill pack update available')
  })

  test('turn copy keeps the English tool name only in English', () => {
    expect(pushCopy('pt-BR').approvalTool('Bash')).toBe('Esperando a sua aprovação')
    expect(pushCopy('en').approvalTool('Bash')).toBe('Waiting for your approval: Bash')
  })

  test('an account without a readable language resolves to English', async () => {
    expect(await accountLanguage('not-an-object-id')).toBe('en')
  })
})
