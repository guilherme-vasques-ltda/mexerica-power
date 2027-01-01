// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pointsAt } from './pointing-words.ts'

test('a request that points at a button, or says to go on, in several languages', () => {
  const points =
    'clique ali|clica no botão azul|clique no último|aperte o azul|carregue no verde, por favor|continue|vai|' +
    'click there|press the blue one|the last one, please|next|haz clic ahí|pulsa el botón rojo|clique ici|' +
    'clicca qui|klick hier|weiter|kliknij tutaj|нажми сюда|натисни тут|klik di sini|यहाँ क्लिक करो|' +
    'এখানে ক্লিক করুন|یہاں کلک کریں|そこを押して|続けてください|여기 눌러줘|点击这里|繼續|กดตรงนี้'

  for (const text of points.split('|')) assert.equal(pointsAt(text), true, text)
})

test('a refusal never points at a button', () => {
  const refuses =
    'no|No.|ese no|ahí no|no pulse ese botón|no toque ahí|no presione el botón azul|no haz clic ahí|' +
    "no, that one|clica no|não clique ali|nesse não|don't click there|not that one|ne clique pas ici|" +
    'non cliccare qui|nicht klicken|nie klikaj|не нажимай|не натискай|jangan klik|यहाँ क्लिक मत करो|' +
    'এখানে ক্লিক করো না|یہاں کلک مت کرو|押さないで|누르지 마|不要点击|別點這裡|อย่ากด'

  for (const text of refuses.split('|')) assert.equal(pointsAt(text), false, text)
})

test('words that go along, and a request about something else, point at nothing', () => {
  const other =
    'ok|por favor|agora|please|now|yes|sim, ok|bitte|ください|请|| 50 |clique em salvar|' +
    'continue preenchendo o cadastro|open the page|abre o relatório'

  for (const text of other.split('|')) assert.equal(pointsAt(text), false, text)
})
