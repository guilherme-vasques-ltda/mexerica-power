// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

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

for (const [app, texts] of Object.entries({ desktop: desktop(), ios: ios(), android: android() })) {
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

  test(`${app}: Polish and Italian do not keep the English plural "Bots"`, () => {
    const found = wrong(
      texts,
      /\bBots\b/u,
      (text, locale) => ['pl', 'it'].includes(locale) && /\bBots\b/u.test(text),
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
