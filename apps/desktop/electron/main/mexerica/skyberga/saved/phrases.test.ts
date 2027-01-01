// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  stepWords,
  templateLocales,
} from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'

import { cleanName, nameKey, nameProblem } from './names.ts'
import { readPhrase } from './phrases.ts'
import { readStep, readSteps } from './read-step.ts'

import type { Locale } from '../../../../../src/i18n/languages.ts'
import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const APPS = ['Mail', 'Agenda', 'Notes', 'Slack', 'Terra e Mar']
const target = (name: string) =>
  Promise.resolve<SavedStep | null>(
    APPS.some((app) => nameKey(app) === nameKey(name)) ? { action: 'open_app', app: name } : null,
  )
const apps = (...names: string[]) => ({
  steps: names.map((app) => ({ action: 'open_app' as const, app })),
})

const SAY: Record<Locale, [save: string, when: string, erase: string]> = {
  en: [
    'save this as good morning',
    'when I say good morning, open Mail and Notes',
    'delete the saved request good morning',
  ],
  'pt-BR': [
    'salve isso como bom dia',
    'quando eu disser bom dia, abra o Mail e a Agenda',
    'apague o pedido salvo bom dia',
  ],
  'pt-PT': [
    'guarda isto como bom dia',
    'sempre que eu disser bom dia, abre o Mail e a Agenda',
    'apaga o pedido guardado bom dia',
  ],
  es: [
    'guarda esto como buenos días',
    'cuando diga buenos días, abre Mail y Notes',
    'borra el pedido guardado buenos días',
  ],
  'es-AR': [
    'guardá esto como buen día',
    'cuando diga buen día, abrí Mail y Notes',
    'borrá el pedido guardado buen día',
  ],
  fr: [
    'enregistre ça comme bonjour tous',
    'quand je dis bonjour tous, ouvre Mail et Notes',
    'supprime la demande enregistrée bonjour tous',
  ],
  it: [
    'salva questo come buongiorno',
    'quando dico buongiorno, apri Mail e Notes',
    'elimina la richiesta salvata buongiorno',
  ],
  de: [
    'speichere das als Guten Morgen',
    'wenn ich Guten Morgen sage, öffne Mail und Notes',
    'lösche die gespeicherte Anfrage Guten Morgen',
  ],
  pl: [
    'zapisz to jako dzień dobry',
    'kiedy powiem dzień dobry, otwórz Mail i Notes',
    'usuń zapisaną prośbę dzień dobry',
  ],
  ru: [
    'сохрани это как доброе утро',
    'когда я скажу доброе утро, открой Mail и Notes',
    'удали сохранённый запрос доброе утро',
  ],
  uk: [
    'збережи це як доброго ранку',
    'коли я скажу доброго ранку, відкрий Mail і Notes',
    'видали збережений запит доброго ранку',
  ],
  id: [
    'simpan ini sebagai selamat pagi',
    'kalau saya bilang selamat pagi, buka Mail dan Notes',
    'hapus permintaan tersimpan selamat pagi',
  ],
  ja: [
    'これをおはようとして保存して',
    'おはようと言ったら、MailとNotesを開いて',
    '保存した依頼おはようを削除して',
  ],
  ko: [
    '이거 좋은 아침으로 저장해',
    '좋은 아침이라고 말하면 Mail과 Notes 열어줘',
    '저장한 요청 좋은 아침을 삭제해',
  ],
  'zh-CN': ['把这个保存为早上好', '当我说早上好时，打开Mail和Notes', '删除已保存的请求早上好'],
  'zh-TW': ['把這個儲存為早安', '當我說早安時，打開Mail和Notes', '刪除已儲存的請求早安'],
  th: [
    'บันทึกสิ่งนี้เป็น สวัสดีตอนเช้า',
    'เมื่อฉันพูดว่า สวัสดีตอนเช้า เปิด Mail และ Notes',
    'ลบคำขอที่บันทึกไว้ สวัสดีตอนเช้า',
  ],
  hi: [
    'इसे सुप्रभात के नाम से सहेजें',
    'जब मैं सुप्रभात कहूँ तो Mail और Notes खोलो',
    'सहेजा हुआ अनुरोध सुप्रभात हटाएँ',
  ],
  bn: [
    'এটা সুপ্রভাত নামে সংরক্ষণ করুন',
    'যখন আমি সুপ্রভাত বলব, Mail এবং Notes খোলো',
    'সংরক্ষিত অনুরোধ সুপ্রভাত মুছুন',
  ],
  ur: [
    'اسے صبح بخیر کے نام سے محفوظ کریں',
    'جب میں صبح بخیر کہوں تو Mail اور Notes کھولو',
    'محفوظ درخواست صبح بخیر حذف کریں',
  ],
  gn: [
    "eñongatu kóva mba'éichapa ramo",
    "ha'éro mba'éichapa, embojuruja Mail ha Notes",
    "embogue mba'ejerure ñongatupyre mba'éichapa",
  ],
}

for (const [locale, [save, when, erase]] of Object.entries(SAY) as [
  Locale,
  [string, string, string],
][])
  test(`${locale}: saves, names in advance and erases by what was said`, async () => {
    const saved = readPhrase(save, locale)
    const planned = readPhrase(when, locale)
    const erased = readPhrase(erase, locale)

    assert.ok(saved?.kind === 'save', save)
    assert.ok(planned?.kind === 'when', when)
    assert.ok(erased?.kind === 'erase' && erased.sure, erase)
    assert.equal(nameKey(planned.name), nameKey(saved.name))
    assert.equal(nameKey(erased.name), nameKey(saved.name))
    assert.equal(nameProblem(saved.name), null)
    const second = locale.startsWith('pt') ? 'Agenda' : 'Notes'

    assert.deepEqual(await readSteps(planned.rest, locale, target), apps('Mail', second))
  })

test('speech has no comma: the name ends where there is something to do', () => {
  const heard = readPhrase('quando eu disser bom dia equipe abra o Mail e a Agenda', 'pt-BR')

  assert.deepEqual(heard, { kind: 'when', name: 'bom dia equipe', rest: 'abra o Mail e a Agenda' })
})

test('sentences about something else go to the conversation', () => {
  for (const text of [
    'salve isso',
    'salve isso como relatorio.pdf',
    'save this as budget.xlsx',
    'salve o documento como rascunho',
    'quando eu disser',
    'bom dia',
    'quando chega o pedido?',
  ])
    assert.equal(readPhrase(text, 'pt-BR'), null, text)
  // Only a name that exists makes this one about a saved request.
  const erased = readPhrase('apague o pedido 123', 'pt-BR')

  assert.ok(erased?.kind === 'erase' && !erased.sure)
})

test('more than opening, and what cannot be told', async () => {
  const read = (text: string) => readSteps(text, 'pt-BR', target)

  assert.deepEqual(await read('abra o Mail, rola para baixo e aumentar o volume'), {
    steps: [
      { action: 'open_app', app: 'Mail' },
      { action: 'window_scroll', direction: 'down', amount: 3 },
      { action: 'volume', change: 'up' },
    ],
  })
  assert.deepEqual(await read('abra o Terra e Mar'), apps('Terra e Mar'))
  assert.deepEqual(await read('abra o Mail e responda a Bia'), { unclear: 'responda a Bia' })
  assert.deepEqual(await read('abra o Inexistente'), { unclear: 'abra o Inexistente' })
  assert.deepEqual(await read('abra lab.test/vendas'), {
    steps: [{ action: 'open_url', url: 'https://lab.test/vendas' }],
  })
})

const EVERY: SavedStep[] = [
  { action: 'open_app', app: 'Mail' },
  { action: 'open_url', url: 'https://lab.test/vendas' },
  { action: 'keys', keys: 'cmd+shift+n' },
  { action: 'keys', keys: 'return' },
  { action: 'menu', menu: 'File > New Note' },
  { action: 'window_scroll', direction: 'up', amount: 3 },
  { action: 'window_scroll', direction: 'down', amount: 3 },
  { action: 'scroll', role: 'AXScrollArea', label: 'Lista', direction: 'up', amount: 3 },
  { action: 'scroll', role: 'AXScrollArea', label: 'Lista', direction: 'down', amount: 3 },
  { action: 'click', role: 'AXButton', label: 'Vendas' },
  { action: 'double_click', role: 'AXButton', label: 'Vendas' },
  { action: 'right_click', role: 'AXButton', label: 'Vendas' },
  { action: 'type', role: 'AXTextField', label: 'Assunto', text: 'Bom dia, equipe!' },
  { action: 'type', role: 'AXTextArea', text: 'Bom dia, equipe!' },
  { action: 'volume', change: 'up' },
  { action: 'volume', change: 'down' },
  { action: 'volume', change: 'mute' },
  { action: 'volume', change: 'unmute' },
]

for (const locale of templateLocales)
  test(`${locale}: the words of each step are read back as that step`, () => {
    for (const step of EVERY) assert.deepEqual(readStep(stepWords(step, locale), locale), step)
  })

test('rewriting a step keeps what its words do not say', () => {
  const link: SavedStep = { action: 'click', role: 'AXLink', label: 'Vendas' }
  const far: SavedStep = { action: 'window_scroll', direction: 'down', amount: 8 }

  assert.deepEqual(readStep('Clicar em Receita', 'pt-BR', link), { ...link, label: 'Receita' })
  assert.deepEqual(readStep('Rolar para cima', 'pt-BR', far), { ...far, direction: 'up' })
  assert.equal(readStep('fazer algo bonito', 'pt-BR'), null)
})

test('a name is never a word that already does something', () => {
  for (const name of [
    'pare',
    'Stop!',
    'de novo',
    'limpa',
    'sim',
    'não',
    'enviar',
    'abre o Mail',
    'weiter',
    'もう一度',
    '取消',
    'rola para baixo',
    'salve isso como x',
  ])
    assert.equal(nameProblem(name), 'command', name)
  for (const name of ['', '   ', '...', 'a'.repeat(61)])
    assert.equal(nameProblem(name), 'invalid', name)
  for (const name of ['482913', 'senha 1234', 'Mar1a!2024'])
    assert.equal(nameProblem(name), 'secret', name)
  for (const name of ['bom dia', 'modo reunião', 'planilha de vendas', 'おはよう', 'early shift'])
    assert.equal(nameProblem(name), null, name)
  assert.equal(cleanName(' “Bom dia”, por favor. '), 'Bom dia')
  assert.equal(nameKey('Modo  REUNIÃO!'), nameKey('modo reuniao'))
})
