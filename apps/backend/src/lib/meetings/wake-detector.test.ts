import { describe, expect, test } from 'bun:test'

import { isBotWakeUtterance, SpeechWakeLimiter } from './wake-detector'

describe('isBotWakeUtterance (MEP-830)', () => {
  test('wakes on explicit PT-BR and EN calls to the bot name', () => {
    expect(isBotWakeUtterance('Ei Ada, qual foi o último ponto?', 'Ada')).toBe(true)
    expect(isBotWakeUtterance('Ada, pode resumir isso?', 'Ada')).toBe(true)
    expect(isBotWakeUtterance('What do you think, Ada?', 'Ada')).toBe(true)
    expect(isBotWakeUtterance('Oi Mexerica, anota essa decisão', 'Mexerica')).toBe(true)
    expect(isBotWakeUtterance('Fala Berga, resume os próximos passos', 'Berga')).toBe(true)
  })

  test('tolerates 1-character STT mishearings for longer bot names (>= 5 chars)', () => {
    expect(isBotWakeUtterance('Ei Mexerika, confirma pra gente', 'Mexerica')).toBe(true)
    expect(isBotWakeUtterance('Bérga, pode verificar isso?', 'Berga')).toBe(true)
  })

  test('does not false-wake on normal conversation or short substrings', () => {
    expect(isBotWakeUtterance('Não tem nada pendente na estrada', 'Ada')).toBe(false)
    expect(isBotWakeUtterance('Cada pessoa vai revisar sua parte', 'Ada')).toBe(false)
    expect(isBotWakeUtterance('Ontem falamos sobre a Ada no meio da frase', 'Ada')).toBe(false)
    expect(isBotWakeUtterance('Vamos fechar o cronograma sexta-feira', 'Mexerica')).toBe(false)
  })
})

describe('SpeechWakeLimiter (MEP-830 + MEP-832 anti-echo)', () => {
  test('enforces 1-at-a-time wake and minimum cooldown between speech wakes', () => {
    const limiter = new SpeechWakeLimiter(15_000)
    const t0 = 1_000_000

    expect(limiter.tryAcquire('bot-1', t0)).toBe(true)
    // Concurrent wake rejected while first turn is still in flight.
    expect(limiter.tryAcquire('bot-1', t0 + 1_000)).toBe(false)
    limiter.release('bot-1')

    // Still inside 15s cooldown: rejected.
    expect(limiter.tryAcquire('bot-1', t0 + 10_000)).toBe(false)
    // Past cooldown: allowed.
    expect(limiter.tryAcquire('bot-1', t0 + 16_000)).toBe(true)
    limiter.release('bot-1')
  })

  test('blocks wakes during playback echo suppression window', () => {
    const limiter = new SpeechWakeLimiter(1_000)
    const t0 = 2_000_000

    limiter.suppressPlayback('bot-1', 8_000, t0)
    expect(limiter.isSuppressed('bot-1', t0 + 3_000)).toBe(true)
    expect(limiter.tryAcquire('bot-1', t0 + 3_000)).toBe(false)
    expect(limiter.isSuppressed('bot-1', t0 + 9_000)).toBe(false)
    expect(limiter.tryAcquire('bot-1', t0 + 9_000)).toBe(true)
  })
})
