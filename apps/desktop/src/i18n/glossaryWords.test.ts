// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { fillText } from './languages.ts'
import { android, desktop, ios } from './loadAppTextsForTest.ts'
import type { AppText } from './loadAppTextsForTest.ts'

// One word per language for a connector, never the plug or the conjunction (DESIGN.md §7.4).
const OTHER_CONNECTOR: Record<string, RegExp> = {
  de: /anschl[uü]ss|verbinder/iu,
  pl: /złącz|łącznik/iu,
  ru: /разъ[её]м|соединител/iu,
  uk: /роз.єм|сполучник|з.єднувач|коннектор/iu,
}
const ENGLISH_CONNECTOR = /\bconnectors?\b/iu
/** The name of a menu item in Grok, which the person looks for in English. */
const GROK_MENU = /Add a custom connector/gu

// "Resume" the verb, translated as the document sent to an employer.
const CURRICULUM =
  /lebenslauf|резюме|curr[ií]cul|życiorys|履歴書|简历|簡歷|履歷|이력서|जीवनवृत्त|रिज़?्यूम/iu

// The AI model, translated as the person who poses for fashion.
const FASHION_MODEL = /\bmodel(?:k[aięąo]|ek)(?!\p{L})|\bmodell[ae]\b|\bmannequin/iu

/** The Drive of the app; Google's own keeps the name Google gives it in each language. */
const OWN_DRIVE = /(?<!Google )\bDrive\b/u

// "Move" a file or a row, translated as telling the person to move.
const MOVE_YOURSELF: Record<string, RegExp> = {
  de: /^bewege sich|^zieh |\bumzug/iu,
  it: /^(?:muoviti|muoversi|spostati|spostarsi|trasferisciti|vai) ?/iu,
  pl: /\b(?:rusz|ruszaj|przesuń|przenieś|przeniosłem) się|przeprowadzk/iu,
  hi: /हटो|बढ़ो|बढ़ें|चले जाओ|चल रहा/u,
  ru: /двигаться|переезжай|переехать|переезд/iu,
  uk: /рухатися|рухайтеся|^перейти|^перейшли|^переходьте|переїзд/iu,
}

function wrong(
  texts: AppText[],
  about: RegExp,
  isWrong: (text: string, locale: string) => boolean,
) {
  return texts
    .filter(({ english }) => about.test(english))
    .flatMap(({ id, translations }) =>
      Object.entries(translations).flatMap(([locale, all]) =>
        all.some((text) => isWrong(text, locale)) ? [`${locale}: ${id}`] : [],
      ),
    )
}

const catalogs = { desktop: desktop(), ios: ios(), android: android() }

for (const [app, texts] of Object.entries(catalogs)) {
  test(`${app}: a connector has one word in each language`, () => {
    const found = wrong(texts, ENGLISH_CONNECTOR, (text, locale) => {
      const own = text.replace(GROK_MENU, '')

      return ENGLISH_CONNECTOR.test(own) || Boolean(OTHER_CONNECTOR[locale]?.test(own))
    })

    assert.deepEqual(found, [])
  })

  test(`${app}: to resume is never a curriculum`, () => {
    assert.deepEqual(
      wrong(texts, /\bresum(?:e|es|ed|ing)\b/iu, (text) => CURRICULUM.test(text)),
      [],
    )
  })

  test(`${app}: an AI model is never a fashion model`, () => {
    const found = wrong(
      texts,
      /\bmodels?\b/iu,
      (text, locale) => ['pl', 'it', 'fr'].includes(locale) && FASHION_MODEL.test(text),
    )

    assert.deepEqual(found, [])
  })

  test(`${app}: Polish and Italian do not keep the English plural "Agents"`, () => {
    const found = wrong(
      texts,
      /\bAgents\b/u,
      (text, locale) => ['pl', 'it'].includes(locale) && /\bAgents\b/u.test(text),
    )

    assert.deepEqual(found, [])
  })

  test(`${app}: Drive is a name, the same in every language`, () => {
    assert.deepEqual(
      wrong(texts, OWN_DRIVE, (text) => !text.includes('Drive')),
      [],
    )
  })

  test(`${app}: to move a thing never tells the person to move`, () => {
    assert.deepEqual(
      wrong(texts, /^(?:Move|Moving|Moved)\b/u, (text, locale) =>
        Boolean(MOVE_YOURSELF[locale]?.test(text)),
      ),
      [],
    )
  })
}

function translated(app: keyof typeof catalogs, key: string, locale: string) {
  const value = catalogs[app].find(({ id }) => id === key)?.translations[locale]?.[0]

  assert.ok(value, `${app} ${locale}: ${key}`)

  return value
}

test('Polish Agent follows the case required by the sentence', () => {
  const connector = 'This account is only used when you talk directly to the Bot.'

  assert.match(translated('desktop', connector, 'pl'), /\bz Agentem\b/u)
  assert.match(translated('desktop', 'Voice for this Bot', 'pl'), /\btego Agenta\b/u)
  for (const [app, instructions, call] of [
    ['desktop', 'Tell this Bot how to work…', 'Call the Bot'],
    ['ios', 'Tell this Bot how to work…', 'Call the Bot'],
    ['android', 'chat_bot_edit_instructions_placeholder', 'mexerica_live_call'],
  ] as const) {
    assert.match(translated(app, instructions, 'pl'), /\btemu Agentowi\b/u)
    assert.match(translated(app, call, 'pl'), /\bdo Agenta\b/u)
  }
})

test('Italian distinguishes a call with the Agent from permission to chat with Agents', () => {
  const call = 'Talk with the Bot like a phone call, with the button beside the microphone.'

  assert.match(translated('desktop', call, 'it'), /\bcon l’Agente\b/u)
  for (const app of ['desktop', 'ios', 'android'] as const) {
    const permission =
      app === 'android' ? 'team_capability_chat' : 'Chat with Bots and work in tasks'

    assert.match(translated(app, permission, 'it'), /\bcon gli Agenti\b/u)
  }
})

test('German file transfer progress says 3 of 10', () => {
  const progress = translated('desktop', 'Moving your files: {copied} of {total}', 'de')

  assert.match(fillText(progress, { copied: 3, total: 10 }), /\b3 von 10\b/u)
  const iosProgress = translated('ios', 'Moving your files: %lld of %lld', 'de')

  assert.match(iosProgress.replace('%1$lld', '3').replace('%2$lld', '10'), /\b3 von 10\b/u)
})

test('the stopped message refers to transferring files', () => {
  for (const [locale, term] of Object.entries({
    de: /verschieben/iu,
    it: /spostamento/iu,
    pl: /przenoszenie/iu,
    ru: /перемещение/iu,
    uk: /переміщення/iu,
    hi: /स्थानांतरण/u,
  })) {
    for (const app of ['desktop', 'ios'] as const) {
      assert.match(translated(app, 'The move was stopped.', locale), term)
    }
  }
  for (const [locale, term] of [
    ['ru', /переехал/iu],
    ['uk', /переїхав/iu],
  ] as const) {
    const desktopKey = '{files} moved. Their old copies are still kept.'
    const iosKey = '%@ moved. Their old copies are still kept.'

    assert.doesNotMatch(translated('desktop', desktopKey, locale), term)
    assert.doesNotMatch(translated('ios', iosKey, locale), term)
  }
})

test('a Bot that cannot be transferred is not expected to move on its own', () => {
  for (const [locale, term] of Object.entries({
    de: /verschoben/iu,
    ru: /переместить/iu,
    uk: /перемістити/iu,
    hi: /स्थानांतरित/u,
  })) {
    assert.match(translated('desktop', 'This Bot is not ready to move.', locale), term)
  }
})
