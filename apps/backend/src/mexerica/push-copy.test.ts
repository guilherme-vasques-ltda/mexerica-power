import { describe, expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from './error-copy'
import { accountLanguage, fillTemplate, pushCopy, pushTemplate } from './push-copy'

describe('push templates (MEP-402)', () => {
  test('presence and sign-out pushes read in the person language', () => {
    expect(fillTemplate(pushTemplate('pt-BR', 'presenceOfflineTitle'), { device: 'MacBook' })).toBe(
      'MacBook ficou offline',
    )
    expect(fillTemplate(pushTemplate('pt-BR', 'signedOutBodySome'), { count: 3 })).toBe(
      '3 conversas nele não rodam até você entrar de novo em Configurações → Computadores.',
    )
    expect(pushTemplate('pt-BR', 'botSignedOutTitle')).toBe('Agente sem login')
  })

  test('a value is placed once, never read again as a placeholder', () => {
    expect(fillTemplate('{name} on {date}', { name: 'A {date} {outro}', date: 'D' })).toBe(
      'A {date} {outro} on D',
    )
    expect(fillTemplate('{name} {missing}', { name: 'x' })).toBe('x {missing}')
  })

  test('unknown language falls back to English', () => {
    expect(pushTemplate('xx-XX', 'triggerPausedTitle')).toBe('Trigger paused')
    expect(pushTemplate(null, 'skillPackTitle')).toBe('Skill pack update available')
  })

  test('new locales return localized push templates', () => {
    expect(pushTemplate('de-DE', 'triggerPausedTitle')).toBe('Auslöser pausiert')
    expect(pushTemplate('pt-PT', 'botSignedOutTitle')).toBe('Agente sem sessão iniciada')
    expect(pushTemplate('es-AR', 'botSignedOutTitle')).toBe('Agente sin sesión iniciada')
    expect(pushTemplate('it', 'triggerPausedTitle')).toBe('Trigger in pausa')
    expect(pushTemplate('pl', 'triggerPausedTitle')).toBe('Wyzwalacz wstrzymany')
    expect(pushTemplate('ru', 'triggerPausedTitle')).toBe('Триггер на паузе')
    expect(pushTemplate('uk', 'triggerPausedTitle')).toBe('Тригер на паузі')
    expect(pushTemplate('hi', 'triggerPausedTitle')).toBe('ट्रिगर रोका गया')
    expect(pushTemplate('bn', 'triggerPausedTitle')).toBe('ট্রিগার বিরত রাখা হয়েছে')
    expect(pushTemplate('ur', 'triggerPausedTitle')).toBe('ٹرگر روک دیا گیا')
    expect(pushTemplate('gn', 'triggerPausedTitle')).toBe('Trigger opyta sapy’a')
  })

  test('an invite names who invited and the conversation in every language the apps ship', () => {
    const said = SUPPORTED_LANGUAGES.map((language) => pushTemplate(language, 'inviteBody'))

    // Spanish reads the same in both of its locales.
    expect(new Set(said).size).toBe(SUPPORTED_LANGUAGES.length - 1)
    for (const line of said) expect(line).toMatch(/\{name\}.*\{title\}/u)
    expect(fillTemplate(pushTemplate('pt-BR', 'inviteBody'), { name: 'Ana', title: 'Metas' })).toBe(
      'Ana convidou você para Metas',
    )
  })

  test('a Task without an answer is said in every language the apps ship', () => {
    for (const name of [
      'noReplyAsk',
      'noReplyNotice',
      'limitContinueNotice',
      'limitContinueAsk',
      'limitMovedAsk',
      'limitMovedNotice',
      'limitAskNotice',
      'actedAskNotice',
      'memoryContinueNotice',
      'memoryContinueAsk',
      'memoryAskNotice',
    ]) {
      const said = SUPPORTED_LANGUAGES.map((language) => pushTemplate(language, name))

      expect(said.filter((line) => line === said[0])).toHaveLength(1)
      for (const line of said) {
        expect(line).toMatch(
          /\bAgen(?:te?)?\b|Агент|エージェント|에이전트|智能体|智慧體|เอเจนต์|एजेंट|এজেন্ট|ایجنٹ/u,
        )
        expect(line).not.toMatch(/\bBots?\b|\n/u)
      }
    }
  })

  test('a cut reply and what Continue sends are said in every language the apps ship', () => {
    for (const name of ['replyCutNotice', 'replyCutContinue']) {
      const said = SUPPORTED_LANGUAGES.map((language) => pushTemplate(language, name))

      expect(said.filter((line) => line === said[0])).toHaveLength(1)
      expect(said.every((line) => line !== name && !line.includes('\n'))).toBe(true)
    }
  })

  test('turn copy keeps the English tool name only in English', () => {
    expect(pushCopy('pt-BR').approvalTool('Bash')).toBe('Esperando a sua aprovação')
    expect(pushCopy('en').approvalTool('Bash')).toBe('Waiting for your approval: Bash')
  })

  test('an account without a readable language resolves to English', async () => {
    expect(await accountLanguage('not-an-object-id')).toBe('en')
  })
})
