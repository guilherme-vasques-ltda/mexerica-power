// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../../../../../src/i18n/languages.ts'
import { RESERVED_WORDS } from './name-words.ts'
import { nameKey, nameProblem } from './names.ts'
import { parseSavedPhrase, readSteps } from './phrases.ts'
import { createTarget } from './target.ts'

const APPS = ['Mail', 'Calendar', 'Agenda', 'Slack', 'Sons and Daughters']
const target = createTarget({
  async resolve(name) {
    const found = APPS.find((app) => app.toLowerCase() === name.toLowerCase())

    return found
      ? { name: found, bundleId: `test.${found}`, sensitive: false, ownApp: false }
      : null
  },
})
const opens = (...apps: string[]) => ({ steps: apps.map((app) => ({ action: 'open_app', app })) })
const read = (text: string) => readSteps(text, target, () => null)

/** Save, teach, remove and two apps, as people of each language say them. */
const SAID: Record<string, [save: string, teach: string, remove: string, two: string]> = {
  en: [
    'save this as bom dia',
    'when I say bom dia, open Mail',
    'delete the request bom dia',
    'open Mail and Calendar',
  ],
  'pt-BR': [
    'salve isso como bom dia',
    'quando eu disser bom dia, abra o Mail',
    'apague o pedido bom dia',
    'abra o Mail e a Agenda',
  ],
  'pt-PT': [
    'guarda isto como bom dia',
    'quando eu disser bom dia, abre o Mail',
    'elimine o pedido bom dia',
    'abre o Mail e a Agenda',
  ],
  es: [
    'guarda esto como bom dia',
    'cuando diga bom dia, abre Mail',
    'borra el pedido bom dia',
    'abre Mail y Calendar',
  ],
  'es-AR': [
    'guardá esto como bom dia',
    'cuando yo diga bom dia, abrí Mail',
    'borrá el pedido bom dia',
    'abrí Mail y Calendar',
  ],
  fr: [
    'enregistre ça comme bom dia',
    'quand je dis bom dia, ouvre Mail',
    'supprime la demande bom dia',
    'ouvre Mail et Calendar',
  ],
  de: [
    'speichere das als bom dia',
    'wenn ich bom dia sage, öffne Mail',
    'lösche die Anfrage bom dia',
    'öffne Mail und Calendar',
  ],
  it: [
    'salva questo come bom dia',
    'quando dico bom dia, apri Mail',
    'elimina la richiesta bom dia',
    'apri Mail e Calendar',
  ],
  pl: [
    'zapisz to jako bom dia',
    'kiedy powiem bom dia, otwórz Mail',
    'usuń prośbę bom dia',
    'otwórz Mail i Calendar',
  ],
  ru: [
    'сохрани это как bom dia',
    'когда я скажу bom dia, открой Mail',
    'удали запрос bom dia',
    'открой Mail и Calendar',
  ],
  uk: [
    'збережи це як bom dia',
    'коли я скажу bom dia, відкрий Mail',
    'видали запит bom dia',
    'відкрий Mail і Calendar',
  ],
  id: [
    'simpan ini sebagai bom dia',
    'kalau saya bilang bom dia, buka Mail',
    'hapus permintaan bom dia',
    'buka Mail dan Calendar',
  ],
  gn: [
    'eñongatu kóva héra bom dia',
    "che ha'éramo bom dia, embojuruja Mail",
    "embogue mba'ejerure bom dia",
    'embojuruja Mail ha Calendar',
  ],
  hi: [
    'इसे bom dia के नाम से सेव करो',
    'जब मैं bom dia कहूँ, तो Mail खोलो',
    'bom dia अनुरोध हटाओ',
    'Mail खोलो और Calendar खोलो',
  ],
  bn: [
    'এটা bom dia নামে সেভ করো',
    'আমি যখন bom dia বলব, তখন Mail খোলো',
    'bom dia অনুরোধ মুছুন',
    'Mail খোলো এবং Calendar খোলো',
  ],
  ur: [
    'اسے bom dia کے نام سے محفوظ کریں',
    'جب میں bom dia کہوں، تو Mail کھولو',
    'bom dia درخواست حذف کریں',
    'Mail کھولو اور Calendar کھولو',
  ],
  'zh-CN': [
    '把这个保存为bom dia',
    '当我说bom dia的时候，打开Mail',
    '删除指令bom dia',
    '打开Mail和Calendar',
  ],
  'zh-TW': [
    '把這個儲存為bom dia',
    '當我說bom dia的時候，打開Mail',
    '刪除指令bom dia',
    '打開Mail和Calendar',
  ],
  ja: [
    'これをbom diaとして保存して',
    'bom diaと言ったら、Mailを開いて',
    'bom diaの依頼を削除して',
    'MailとCalendarを開いて',
  ],
  ko: [
    '이거 bom dia로 저장해 줘',
    'bom dia라고 말하면 Mail 열어',
    'bom dia 요청 삭제해 줘',
    'Mail 열고 Calendar 열어',
  ],
  th: [
    'บันทึกสิ่งนี้เป็น bom dia',
    'เมื่อฉันพูดว่า bom dia ให้เปิด Mail',
    'ลบคำขอ bom dia',
    'เปิด Mail และ Calendar',
  ],
}

test('each of the 21 languages saves, teaches, deletes and opens two apps', async () => {
  assert.deepEqual(Object.keys(SAID).sort(), LOCALES.map(({ code }) => code).sort())
  for (const [locale, [save, teach, remove, two]] of Object.entries(SAID)) {
    assert.deepEqual(parseSavedPhrase(save), { kind: 'save', name: 'bom dia' }, `${locale} save`)
    assert.deepEqual(parseSavedPhrase(remove), { kind: 'remove', name: 'bom dia' }, `${locale} del`)
    const taught = parseSavedPhrase(teach)

    assert.ok(taught?.kind === 'teach' && taught.sure, `${locale} teach`)
    assert.equal(taught.splits[0]!.name, 'bom dia', `${locale} name`)
    assert.deepEqual(await read(taught.splits[0]!.steps), opens('Mail'), `${locale} steps`)
    const pair = locale === 'pt-BR' || locale === 'pt-PT' ? 'Agenda' : 'Calendar'

    assert.deepEqual(await read(two), opens('Mail', pair), `${locale} two`)
  }
})

test('case, accents, quotes, punctuation and polite edges do not matter', () => {
  for (const text of [
    'Salve isso como "Bom Dia".',
    'por favor, SALVE ISSO COMO Bom Dia!',
    'salve isso como “Bom Dia”, por favor',
  ])
    assert.deepEqual(parseSavedPhrase(text), { kind: 'save', name: 'Bom Dia' }, text)
})

test('questions, Save As and ordinary requests are not ours', () => {
  for (const text of [
    'salve isso como bom dia?',
    'salve como relatório',
    'save as report',
    'delete the file bom dia',
    'abra o Mail',
    'bom dia',
  ])
    assert.equal(parseSavedPhrase(text), null, text)
})

test('with no comma, the first split whose rest is all steps is there to take', async () => {
  const taught = parseSavedPhrase('quando eu disser bom dia abra o Mail e a Agenda')

  assert.ok(taught?.kind === 'teach' && !taught.sure)
  for (const split of taught.splits) {
    const found = await read(split.steps)

    if ('part' in found) continue
    assert.equal(split.name, 'bom dia')
    assert.deepEqual(found, opens('Mail', 'Agenda'))

    return
  }
  assert.fail('no split read')
})

test('a name that holds an "and" stays whole, and an unknown part is told', async () => {
  assert.deepEqual(
    await read('open Sons and Daughters and Mail'),
    opens('Sons and Daughters', 'Mail'),
  )
  assert.deepEqual(await read('open Mail and order a pizza'), { part: 'order a pizza' })
  assert.deepEqual(await read('open Nothing'), { part: 'open Nothing' })
  assert.deepEqual(await read('Mail and Calendar'), { part: 'Mail and Calendar' })
  assert.deepEqual(await read('open example.com'), {
    steps: [{ action: 'open_url', url: 'https://example.com/' }],
  })
})

test('no word that already means something may be a name', () => {
  for (const word of RESERVED_WORDS) assert.equal(nameProblem(word), 'command', word)
  for (const word of [
    'de novo',
    'nova aba',
    'abra o Mail',
    'salve isso como x',
    'Skyberga',
    'não envie',
    "don't send",
    'Sim!',
  ])
    assert.equal(nameProblem(word), 'command', word)
})

test('a name has a size and a letter or number', () => {
  for (const name of ['a', '!!', 'x'.repeat(41), 'um dois três quatro cinco seis sete'])
    assert.equal(nameProblem(name), 'invalid', name)
  for (const name of ['bom dia', '早', 'rotina 2', 'fechar o dia'])
    assert.equal(nameProblem(name), null, name)
  assert.equal(nameProblem('contraseña: abc'), 'secret')
  assert.equal(nameKey(' "Bom  Día!" '), 'bom dia')
})
