// What the panel and Settings say about Live mode, contract 1.4: every state, every pause and
// every closed error has honest words, and none of them moves to another provider. Also the
// person's Live choices in the settings, as this page reads, sends and keeps them.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createV14Fixtures, FIXTURE_NOW } from '../../../../../packages/skyberga/src/fixtures.ts'
import {
  isLiveConfig,
  LIVE_ERRORS,
  LIVE_MAX_FPS,
  LIVE_PAUSE_REASONS,
  LIVE_PROVIDERS,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { LOCALES } from '../../i18n/languages.ts'

import { LIVE_AUDIO_PT_BR } from './copy.live-audio.ts'
import { LIVE_AVAILABILITY, LIVE_PT_BR } from './copy.live.ts'
import { SKY_PT_BR } from './copy.ts'
import { sayIn } from './describe.ts'
import {
  fitChoice,
  LIVE_KEY_SOURCE,
  liveChoiceOf,
  liveConfigOf,
  liveKeySaved,
  liveMissing,
  liveStatus,
  NO_LIVE_CHOICE,
} from './live-settings.ts'
import {
  LIVE_ERROR_COPY,
  LIVE_PAUSE_COPY,
  liveErrorFor,
  liveQuestion,
  liveView,
} from './live-view.ts'
import { createMemorySettingsBridge, DEFAULT_SETTINGS } from './memory-settings.ts'
import { guardSettings } from './settings-guard.ts'
import { readSettings } from './settings-shape.ts'

import type { SkybergaSettingsState } from './bridge.ts'
import type { LiveSnapshot } from './live-bridge.ts'

const { snapshots, configs } = createV14Fixtures(FIXTURE_NOW)
const pt = sayIn('pt-BR')
const en = sayIn('en')
const paused = (reason: string, config = configs.gemini): LiveSnapshot =>
  ({
    ...snapshots.protected_app,
    config,
    broadcast: {
      ...snapshots.protected_app.broadcast,
      provider: config.provider,
      pausedReason: reason,
    },
  }) as LiveSnapshot
const OTHER = {
  gemini_live: /OpenAI|Realtime|GPT/,
  gemini_duplex: /OpenAI|Realtime|GPT/,
  openai_realtime: /Gemini|Google/,
  openai_live: /Gemini|Google/,
} as const

test('with Live off, or with no snapshot, the panel has nothing to say about Live', () => {
  for (const snapshot of [null, snapshots.off]) {
    const view = liveView(snapshot, false, pt)

    assert.equal(view.phase, 'off')
    assert.deepEqual(view.media, [])
    assert.equal(view.origin, null)
    assert.equal(view.micButton, null)
    assert.equal(view.canInterrupt, false)
    assert.equal(view.pause, null)
  }
})

test('while it connects nothing is on the air, and nothing is said to be', () => {
  const view = liveView(snapshots.connecting, false, pt)

  assert.equal(view.phase, 'connecting')
  assert.deepEqual(view.media, [])
  assert.equal(view.micButton, null)
  assert.equal(view.origin, 'Gemini Live · Mexerica Cloud')
})

test('listening and speaking show the microphone and the screen exactly as main said', () => {
  const listening = liveView(snapshots.listening, false, pt)
  const speaking = liveView(snapshots.speaking, false, pt)
  const openai = liveView(snapshots.openai, false, pt)

  assert.equal(listening.phase, 'listening')
  assert.deepEqual(
    listening.media.map((m) => [m.kind, m.state, m.label]),
    [
      ['mic', 'live', 'Microfone ao vivo'],
      ['screen', 'live', 'Tela ao vivo'],
    ],
  )
  assert.equal(listening.micButton, 'mute')
  assert.equal(listening.canInterrupt, false)
  assert.equal(speaking.phase, 'speaking')
  assert.equal(speaking.canInterrupt, true)
  assert.equal(openai.origin, 'OpenAI · Chave própria')
  // Muted by the person: the microphone is off the air and the screen still goes.
  const muted = liveView(
    { ...snapshots.listening, broadcast: { ...snapshots.listening.broadcast, micLive: false } },
    false,
    pt,
  )

  assert.deepEqual(
    muted.media.map((m) => m.label),
    ['Microfone fora do ar', 'Tela ao vivo'],
  )
  assert.equal(muted.micButton, 'unmute')
  // A config with no voice has no microphone to show and none to mute.
  const screenOnly = liveView(
    {
      ...snapshots.listening,
      config: { ...configs.gemini, voiceEnabled: false },
      broadcast: { ...snapshots.listening.broadcast, micLive: false },
    },
    false,
    pt,
  )

  assert.deepEqual(
    screenOnly.media.map((m) => m.kind),
    ['screen'],
  )
  assert.equal(screenOnly.micButton, null)
})

test('each pause has its own words, and never shows anything as live', () => {
  assert.equal(LIVE_PAUSE_REASONS.length, 13)
  assert.deepEqual(Object.keys(LIVE_PAUSE_COPY).sort(), [...LIVE_PAUSE_REASONS].sort())
  const titles = new Set<string>()

  for (const reason of LIVE_PAUSE_REASONS)
    for (const config of [configs.gemini, configs.openai]) {
      const view = liveView(paused(reason, config), false, pt)

      assert.equal(view.phase, 'paused')
      assert.equal(view.pause?.reason, reason)
      assert.match(view.pause.title, /^Live pausado: /, reason)
      assert.ok(view.pause.line.length > 10, reason)
      assert.doesNotMatch(`${view.pause.title} ${view.pause.line}`, /[{}]/, reason)
      // No pause names the provider the person did not choose.
      assert.doesNotMatch(`${view.pause.title} ${view.pause.line}`, OTHER[config.provider], reason)
      assert.deepEqual(
        view.media.map((m) => m.state),
        ['paused', 'paused'],
      )
      assert.equal(view.micButton, null)
      assert.equal(view.canInterrupt, false)
      assert.equal(view.pause.actions.at(-1), 'end')
      titles.add(view.pause.title)
    }
  assert.equal(titles.size, LIVE_PAUSE_REASONS.length + 2)
  assert.deepEqual(liveView(paused('screen_permission'), false, pt).pause?.actions, [
    'openScreenSettings',
    'end',
  ])
  assert.deepEqual(liveView(paused('mic_muted'), false, pt).pause?.actions, ['unmute', 'end'])
  assert.deepEqual(liveView(paused('consent_revoked'), false, pt).pause?.actions, [
    'openSettings',
    'end',
  ])
  // A privacy pause never offers to unmute its way out.
  for (const reason of ['protected_app', 'secure_input'])
    assert.deepEqual(liveView(paused(reason), false, pt).pause?.actions, ['continue', 'end'])
  assert.match(
    liveView(paused('provider_disconnected'), false, pt).pause?.line ?? '',
    /A conexão com o Gemini Live caiu\. Não troquei de provedor\./,
  )
})

const duplex = {
  ...configs.gemini,
  provider: 'gemini_duplex' as const,
  credentialSource: 'byok' as const,
}
const costPaused = (reason: string, spentMicroUsd: number, config = duplex): LiveSnapshot => {
  const base = paused(reason, config)

  return {
    ...base,
    broadcast: { ...base.broadcast, liveMs: 90_000, spentMicroUsd, capMicroUsd: 1_000_000 },
  } as LiveSnapshot
}

test('missing usage is its own pause, never a dropped connection, and Live can go on', () => {
  const view = liveView(costPaused('usage_unavailable', 400_000), false, pt).pause

  assert.equal(view?.reason, 'usage_unavailable')
  assert.equal(view?.title, 'Live pausado: Conversa natural (beta) parou de informar o uso')
  assert.match(view?.line ?? '', /não consigo manter o custo abaixo do teto/)
  assert.doesNotMatch(`${view?.title} ${view?.line}`, /caiu|desconect|teto de custo atingido/i)
  assert.deepEqual(view?.actions, ['continue', 'end'])
  // A real drop still says so.
  const dropped = liveView(costPaused('provider_disconnected', 400_000), false, pt).pause

  assert.match(dropped?.title ?? '', /desconectou/)
  assert.notEqual(dropped?.title, view?.title)
  // A start or unmute refused for missing usage says the same, never a safety rule.
  const error = LIVE_ERROR_COPY.live_usage_unavailable
  const said = [error.title, ...error.lines].map((key) => pt(key)).join(' ')

  assert.equal(liveErrorFor(duplex, 'live_usage_unavailable'), 'live_usage_unavailable')
  assert.match(said, /^Os números de uso pararam de chegar .*o Live continua pausado/)
  assert.doesNotMatch(said, /regra de segurança|Nada foi enviado|caiu|desconect/i)
  assert.equal(error.settings, false)
})

test('a dropped Natural conversation agrees with its name, and Gemini Live keeps its words', () => {
  const drop = liveView(costPaused('provider_disconnected', 0), false, pt).pause

  assert.equal(drop?.title, 'Live pausado: a Conversa natural (beta) desconectou')
  assert.equal(drop?.line, 'A conexão com a Conversa natural (beta) caiu. Não troquei de provedor.')
  assert.deepEqual(drop?.actions, ['continue', 'end'])
  assert.doesNotMatch(`${drop?.title} ${drop?.line}`, /\bo Conversa|com o Conversa/)
  assert.equal(
    liveView(paused('provider_disconnected'), false, pt).pause?.line,
    'A conexão com o Gemini Live caiu. Não troquei de provedor.',
  )
  assert.equal(
    liveView(costPaused('provider_disconnected', 0), false, en).pause?.title,
    'Live paused: Natural conversation (beta) disconnected',
  )
})

test('a cost pause short of the cap is the margin, and only a spent cap says it was reached', () => {
  const margin = liveView(costPaused('cost_cap', 990_000), false, pt).pause
  const reached = liveView(costPaused('cost_cap', 1_000_000), false, pt).pause
  const over = liveView(costPaused('cost_cap', 1_200_000), false, pt).pause

  assert.equal(margin?.reason, 'cost_cap')
  assert.equal(margin?.title, 'Live pausado: perto do teto de custo')
  assert.match(margin?.line ?? '', /^Pausei em cerca de .*0[.,]99 de .*1[.,]00 \(estimativa\)/)
  assert.doesNotMatch(`${margin?.title} ${margin?.line}`, /atingido|chegou ao teto/)
  assert.deepEqual(margin?.actions, ['raiseCap', 'openSettings', 'end'])
  for (const view of [reached, over]) {
    assert.equal(view?.title, 'Live pausado: teto de custo atingido')
    assert.match(view?.line ?? '', /chegou ao teto de .*1[.,]00/)
    assert.deepEqual(view?.actions, ['raiseCap', 'openSettings', 'end'])
  }
  for (const view of [margin, reached, over])
    assert.match(view?.more ?? '', /^Ou permita mais .*1[.,]00, só nesta sessão\.$/)
  const highest = costPaused('cost_cap', 20_000_000)

  highest.broadcast.capMicroUsd = 20_000_000
  const top = liveView(highest, false, pt).pause

  assert.equal(top?.more, null, 'at the highest cap there is no more to allow')
  assert.deepEqual(top?.actions, ['openSettings', 'end'])
  assert.equal(liveView(costPaused('usage_unavailable', 0), false, pt).pause?.more, null)
  // An older snapshot without the meter keeps the words it always had.
  assert.equal(liveView(paused('cost_cap'), false, pt).pause?.title, reached?.title)
  for (const view of [margin, liveView(costPaused('usage_unavailable', 0), false, en).pause])
    assert.doesNotMatch(`${view?.title} ${view?.line}`, /[{}]/)
})

test('a state this page cannot read shows nothing as live and nothing as safely off', () => {
  for (const snapshot of [null, snapshots.off, snapshots.listening, snapshots.speaking]) {
    const view = liveView(snapshot, true, pt)

    assert.equal(view.phase, 'unknown')
    assert.deepEqual(view.media, [])
    assert.equal(view.micButton, null)
    assert.equal(view.canInterrupt, false)
  }
})

test('each closed error has honest words in both languages', () => {
  assert.equal(LIVE_ERRORS.length, 24)
  assert.deepEqual(Object.keys(LIVE_ERROR_COPY).sort(), [...LIVE_ERRORS].sort())
  const titles = new Set<string>()

  for (const error of LIVE_ERRORS) {
    const copy = LIVE_ERROR_COPY[error]
    const said = [copy.title, ...copy.lines].map((key) => pt(key)).join(' ')
    const english = [copy.title, ...copy.lines].map((key) => en(key)).join(' ')

    titles.add(pt(copy.title))
    assert.ok(copy.lines.length > 0, error)
    assert.doesNotMatch(`${said} ${english}`, /[{}|]/, error)
    assert.notEqual(said, english, error)
    // Nothing promises, or hints at, moving to another provider or another credential.
    assert.doesNotMatch(
      said,
      /vou trocar|troquei para|tentando outro|usando outro|em vez d/i,
      error,
    )
    assert.doesNotMatch(english, /falling back|fallback|switched to|trying another|instead/i, error)
  }
  assert.equal(titles.size, LIVE_ERRORS.length)
  for (const provider of LIVE_PROVIDERS)
    for (const kind of ['missing_key', 'invalid_key', 'disconnected'] as const) {
      const copy = LIVE_ERROR_COPY[`${provider}_${kind}`]
      const said = [copy.title, ...copy.lines].map((key) => pt(key)).join(' ')

      // A provider's failure names that provider only, and says nothing was switched.
      assert.doesNotMatch(pt(copy.title), OTHER[provider])
      assert.match(said, /Não troquei de provedor nem de chave: essa escolha é só sua\./)
      assert.equal(copy.settings, kind !== 'disconnected')
    }
  assert.match(
    pt(LIVE_ERROR_COPY.live_consent_revoked.lines[0]),
    /Dê a permissão do Modo Live em Configurações › Skyberga\./,
  )
  // No internal name reaches the person.
  assert.doesNotMatch(pt(LIVE_ERROR_COPY.live_consent_revoked.lines[0]), /Jev/)
})

test('all 21 desktop locales describe preparation, local audio failure and what is paused', () => {
  for (const { code } of LOCALES)
    for (const key of Object.keys(LIVE_AUDIO_PT_BR) as (keyof typeof LIVE_AUDIO_PT_BR)[]) {
      const text = sayIn(code)(key)

      assert.ok(text.trim(), `${code}: ${key}`)
      if (code !== 'en') assert.notEqual(text, key, `${code}: ${key}`)
    }
})

test('an error that is not about this stream is shown as a lost connection', () => {
  const byok = { ...configs.gemini, credentialSource: 'byok' } as const

  assert.equal(liveErrorFor(byok, 'gemini_live_missing_key'), 'gemini_live_missing_key')
  assert.equal(
    liveErrorFor(configs.openai, 'openai_realtime_invalid_key'),
    'openai_realtime_invalid_key',
  )
  // Another provider's failure is never shown under this stream.
  assert.equal(liveErrorFor(byok, 'openai_realtime_missing_key'), 'live_comm_error')
  assert.equal(liveErrorFor(configs.openai, 'gemini_live_disconnected'), 'live_comm_error')
  // Through Mexerica Cloud there is no key of the person's to be missing.
  assert.equal(liveErrorFor(configs.gemini, 'gemini_live_missing_key'), 'live_comm_error')
  assert.equal(liveErrorFor(configs.gemini, 'gemini_live_disconnected'), 'gemini_live_disconnected')
  assert.equal(liveErrorFor(null, 'gemini_live_invalid_key'), 'live_comm_error')
  for (const error of LIVE_ERRORS.filter((code) => code.startsWith('live_')))
    for (const config of [null, configs.gemini, configs.openai])
      assert.equal(liveErrorFor(config, error), error)
})

test('the question before Live turns on names what goes live, the provider and the credential', () => {
  assert.equal(
    liveQuestion(configs.gemini, pt),
    'O seu microfone e a sua tela vão ao vivo para o Gemini Live, pelo Mexerica Cloud, até você parar.',
  )
  assert.equal(
    liveQuestion({ ...configs.openai, videoEnabled: false, maxFps: 0 }, pt),
    'O seu microfone vai ao vivo para o OpenAI, com a sua chave, até você parar.',
  )
  assert.equal(
    liveQuestion({ ...configs.gemini, voiceEnabled: false }, pt),
    'A sua tela vai ao vivo para o Gemini Live, pelo Mexerica Cloud, até você parar.',
  )
})

test('Live availability and the off state are distinct in every Desktop locale', () => {
  for (const { code } of LOCALES) {
    const { setup, off } = LIVE_AVAILABILITY[code]

    assert.ok(setup.trim() && off.trim())
    assert.notEqual(setup, off)
  }
  assert.equal(LIVE_AVAILABILITY['pt-BR'].setup, 'Disponível · falta configurar')
  assert.equal(LIVE_AVAILABILITY.en.setup, 'Available · setup required')
})

test('the Live words are Portuguese of their own and keep the product names', () => {
  for (const [key, portuguese] of Object.entries(LIVE_PT_BR))
    assert.equal(SKY_PT_BR[key as keyof typeof SKY_PT_BR], portuguese, key)
  assert.equal(pt('Live mode'), 'Modo Live')
  assert.equal(pt('Listening'), 'Ouvindo')
  assert.equal(pt('Speaking'), 'Falando')
  assert.equal(pt('Mute microphone'), 'Silenciar microfone')
  assert.equal(pt('Unmute microphone'), 'Reativar microfone')
  assert.equal(pt('Interrupt speech'), 'Interromper fala')
  assert.equal(pt('Own key|live'), 'Chave própria')
  assert.equal(pt('Mexerica Cloud|live'), 'Mexerica Cloud')
})

test('a Live choice becomes a config only when all of it was chosen, and nothing is filled in', () => {
  assert.equal(liveConfigOf(NO_LIVE_CHOICE), null)
  assert.deepEqual(
    liveMissing(NO_LIVE_CHOICE).map((part) => pt(part)),
    ['o provedor', 'de onde vem a chave', 'voz ou tela'],
  )
  const partial = [
    { ...NO_LIVE_CHOICE, provider: 'gemini_live' },
    { ...NO_LIVE_CHOICE, credentialSource: 'cloud' },
    { ...NO_LIVE_CHOICE, voiceEnabled: true },
    { ...NO_LIVE_CHOICE, provider: 'gemini_live', voiceEnabled: true },
    { ...NO_LIVE_CHOICE, credentialSource: 'byok', videoEnabled: true },
    // Everything named but nothing to go live: not a config.
    { ...NO_LIVE_CHOICE, provider: 'gemini_live', credentialSource: 'cloud' },
  ] as const

  for (const choice of partial) assert.equal(liveConfigOf(choice), null, JSON.stringify(choice))
  for (const provider of ['gemini_live', 'openai_realtime'] as const)
    for (const credentialSource of ['cloud', 'byok'] as const)
      for (const [voiceEnabled, videoEnabled] of [
        [true, true],
        [true, false],
        [false, true],
      ] as const) {
        const config = liveConfigOf({ provider, credentialSource, voiceEnabled, videoEnabled })

        assert.equal(isLiveConfig(config), true)
        assert.deepEqual(config, {
          provider,
          credentialSource,
          voiceEnabled,
          videoEnabled,
          // The contract's ceiling when the screen goes, and none when it does not.
          maxFps: videoEnabled ? LIVE_MAX_FPS : 0,
        })
        assert.deepEqual(config && liveConfigOf(liveChoiceOf(config)), config)
      }
  assert.equal(LIVE_MAX_FPS, 1)
  // The beta providers run only with the person's own key, and GPT-Live only with voice.
  const own = { credentialSource: 'byok', voiceEnabled: true } as const

  assert.equal(
    liveConfigOf({
      ...own,
      provider: 'gemini_duplex',
      credentialSource: 'cloud',
      videoEnabled: false,
    }),
    null,
  )
  assert.equal(
    liveConfigOf({
      ...own,
      provider: 'openai_live',
      credentialSource: 'cloud',
      videoEnabled: false,
    }),
    null,
  )
  assert.equal(liveConfigOf({ ...own, provider: 'openai_live', videoEnabled: true }), null)
  assert.equal(
    liveConfigOf({ ...own, provider: 'gemini_duplex', voiceEnabled: false, videoEnabled: true }),
    null,
  )
  for (const provider of ['gemini_duplex', 'openai_live'] as const)
    assert.equal(isLiveConfig(liveConfigOf({ ...own, provider, videoEnabled: false })), true)
  assert.deepEqual(LIVE_KEY_SOURCE, {
    gemini_live: 'gemini_live',
    openai_realtime: 'openai_realtime',
    gemini_duplex: 'gemini_live',
    openai_live: 'openai_realtime',
  })
})

test('a beta provider is fitted to what it allows: own key, and voice', () => {
  const chosen = {
    provider: null,
    credentialSource: 'cloud',
    voiceEnabled: false,
    videoEnabled: true,
  } as const

  assert.deepEqual(fitChoice({ ...chosen, provider: 'openai_live' }), {
    provider: 'openai_live',
    credentialSource: 'byok',
    voiceEnabled: true,
    videoEnabled: false,
  })
  assert.deepEqual(fitChoice({ ...chosen, provider: 'gemini_duplex' }), {
    provider: 'gemini_duplex',
    credentialSource: 'byok',
    voiceEnabled: true,
    videoEnabled: true,
  })
  assert.deepEqual(fitChoice({ ...chosen, provider: 'gemini_live' }), {
    ...chosen,
    provider: 'gemini_live',
  })
})

test('the status line says ready only with a config, its own permission and its key', () => {
  const base: SkybergaSettingsState = { ...DEFAULT_SETTINGS, enabled: true }
  const status = (more: Partial<SkybergaSettingsState>) =>
    liveStatus({ ...base, ...more }, NO_LIVE_CHOICE, pt)
  const byok = { ...configs.openai, bargeInBudgetMs: undefined }

  assert.deepEqual(status({}), {
    tone: 'neutral',
    ready: false,
    line: 'Falta: o provedor, de onde vem a chave, voz ou tela.',
  })
  assert.equal(status({ liveConfig: configs.gemini }).ready, false)
  assert.equal(
    status({ liveConfig: configs.gemini }).line,
    'Escolhido, sem permissão: Gemini Live pelo Mexerica Cloud, com microfone e tela.',
  )
  assert.deepEqual(status({ liveConfig: configs.gemini, liveConsent: true }), {
    tone: 'success',
    ready: true,
    line: 'Pronto: Gemini Live pelo Mexerica Cloud, com microfone e tela.',
  })
  // The person's own key, and no key: not ready, even with the permission, and no other
  // credential stands in.
  const noKey = status({ liveConfig: byok, liveConsent: true })

  assert.equal(noKey.ready, false)
  assert.equal(noKey.tone, 'warning')
  assert.match(noKey.line, /Falta a chave\. Adicione uma para usar o Modo Live\./)
  // The Gemini key does not count for OpenAI Realtime, nor a key Mexerica holds for anything.
  assert.equal(status({ liveConfig: byok, liveConsent: true, geminiKeySaved: true }).ready, false)
  assert.equal(
    status({ liveConfig: byok, liveConsent: true, openaiMexericaKeyAvailable: true }).ready,
    false,
  )
  assert.equal(status({ liveConfig: byok, liveConsent: true, openaiKeySaved: true }).ready, false)
  assert.equal(
    status({ liveConfig: byok, liveConsent: true, openaiRealtimeKeySaved: true }).ready,
    true,
  )
  assert.equal(liveKeySaved(base, 'gemini_live'), false)
  assert.equal(liveKeySaved({ ...base, geminiKeySaved: true }, 'gemini_live'), false)
  assert.equal(liveKeySaved({ ...base, geminiLiveKeySaved: true }, 'gemini_live'), true)
  assert.equal(liveKeySaved({ ...base, geminiKeySaved: true }, 'openai_realtime'), false)
})

test('settings are read with the Live choices whole, or refused whole', () => {
  const base = { ...DEFAULT_SETTINGS, enabled: true }

  // Without the fields, as a main that knows nothing of Live sends them.
  assert.equal(readSettings(base)?.liveConfig, undefined)
  assert.equal(readSettings(base)?.liveConsent, undefined)
  assert.deepEqual(
    readSettings({ ...base, liveConfig: null, liveConsent: false })?.liveConfig,
    null,
  )
  const read = readSettings({ ...base, liveConfig: configs.openai, liveConsent: true })

  assert.deepEqual(read?.liveConfig, configs.openai)
  assert.equal(read?.liveConsent, true)
  const refused: object[] = [
    { liveConfig: { ...configs.gemini, maxFps: 2 } },
    { liveConfig: { ...configs.gemini, voiceEnabled: false, videoEnabled: false } },
    { liveConfig: { ...configs.gemini, credentialSource: 'oauth' } },
    { liveConfig: { ...configs.gemini, provider: 'other' } },
    { liveConfig: { ...configs.gemini, apiKey: 'x' } },
    { liveConfig: 'gemini_live' },
    { liveConfig: configs.gemini, liveConsent: 'yes' },
    // A permission with nothing chosen is a permission for nothing: refused.
    { liveConsent: true },
    { liveConfig: null, liveConsent: true },
  ]

  for (const more of refused)
    assert.equal(readSettings({ ...base, ...more }), null, JSON.stringify(more))
})

test('the Live permission never rides with a change of what it covers', async () => {
  const sent: unknown[] = []
  const memory = createMemorySettingsBridge({ enabled: true })
  const settings = guardSettings({
    ...memory,
    update: (patch) => {
      sent.push(patch)

      return memory.update(patch)
    },
  })
  const bad: object[] = [
    { liveConfig: configs.gemini, liveConsent: true },
    { liveConfig: { ...configs.gemini, maxFps: 2 } },
    { liveConfig: { ...configs.gemini, voiceEnabled: false, videoEnabled: false } },
    { liveConfig: null },
    { liveConsent: 'yes' },
  ]

  for (const patch of bad) await assert.rejects(settings.update(patch as never), TypeError)
  assert.equal(sent.length, 0)
  // Nothing chosen yet: main refuses a permission for nothing.
  await assert.rejects(settings.update({ liveConsent: true }))
  const chosen = await settings.update({ liveConfig: configs.gemini, liveConsent: false })

  assert.deepEqual(chosen.liveConfig, configs.gemini)
  assert.equal(chosen.liveConsent, false)
  assert.equal(
    (await settings.update({ liveConsent: true, liveConsentFor: configs.gemini })).liveConsent,
    true,
  )
  // Any change of the config takes the permission back, even sent with nothing about it.
  const changed = await settings.update({ liveConfig: configs.openai })

  assert.deepEqual(changed.liveConfig, configs.openai)
  assert.equal(changed.liveConsent, false)
  assert.equal(
    (await settings.update({ liveConsent: true, liveConsentFor: configs.openai })).liveConsent,
    true,
  )
  assert.equal((await settings.update({ liveConsent: false })).liveConsent, false)
  // The permission for Jev and the one for Live are two: neither gives the other.
  const jev = await settings.update({ consent: true })

  assert.equal(jev.decision.consent, true)
  assert.equal(jev.liveConsent, false)
})

test('on the air, the panel shows time and estimated spend, and warns near the cap', () => {
  const metered = (spentMicroUsd: number): LiveSnapshot =>
    ({
      ...snapshots.listening,
      broadcast: {
        ...snapshots.listening.broadcast,
        liveMs: 65_000,
        spentMicroUsd,
        capMicroUsd: 1_000_000,
      },
    }) as LiveSnapshot
  const calm = liveView(metered(120_000), false, pt).meter
  const near = liveView(metered(800_000), false, pt).meter

  assert.match(calm?.line ?? '', /^01:05 · cerca de .*0[.,]12 de .*1[.,]00$/)
  assert.equal(calm?.near, false)
  assert.equal(near?.near, true)
  // Without a meter from main, nothing is made up.
  assert.equal(liveView(snapshots.listening, false, pt).meter, null)
  assert.equal(liveView(paused('cost_cap'), false, pt).meter, null)
  assert.match(liveView(paused('cost_cap'), false, pt).pause?.title ?? '', /teto de custo/)
})

test('the cost cap in the settings is a whole number of cents within the allowed range', () => {
  const base = readSettings(DEFAULT_SETTINGS)!

  assert.equal(readSettings({ ...base, liveCapCents: 200 })?.liveCapCents, 200)
  for (const wrong of [0, 5, 2001, 1.5, '100', null])
    assert.equal(readSettings({ ...base, liveCapCents: wrong }), null, String(wrong))
})
