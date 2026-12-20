// Settings > Voice: the notice about Meta that Muse dictation needs, in every state it can show.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

Object.assign(globalThis, {
  window: { addEventListener() {}, removeEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { MuseTermsNotice } = await import('./MuseTerms')

const noop = () => {}
const notice = (terms?: { version: number; accepted: boolean }, failed = false) =>
  renderToStaticMarkup(
    <MuseTermsNotice terms={terms} failed={failed} busy={false} onAccept={noop} onRevoke={noop} />,
  )

test('the notice says Meta does not train by default and never promises the audio is deleted', () => {
  const html = notice({ version: 2, accepted: false })

  assert.ok(html.includes('a Meta não usa seu conteúdo para treinar os modelos'))
  assert.ok(html.includes('não substitui a permissão da Meta'))
  assert.ok(!html.includes('assinatura de programação'))
  assert.ok(html.includes('O ditado com o Muse fica desligado até você aceitar.'))
  assert.ok(html.includes('>Aceitar</span></button>'))
  assert.ok(!html.includes('Retirar aceite'))
})

test('once accepted it can be withdrawn, and says what withdrawing does not undo', () => {
  const html = notice({ version: 2, accepted: true })

  assert.ok(html.includes('Você aceitou este aviso.'))
  assert.ok(html.includes('>Retirar aceite</span></button>'))
  assert.ok(html.includes('o áudio que já chegou à Meta não é apagado'))
  assert.ok(!html.includes('>Aceitar</span></button>'))
})

test('the first notice, accepted or not, offers no button: the server must be updated', () => {
  for (const accepted of [true, false]) {
    const html = notice({ version: 1, accepted })

    assert.ok(html.includes('Este servidor precisa ser atualizado para usar o Muse.'))
    assert.ok(!html.includes('<button'))
    assert.ok(!html.includes('Você aceitou este aviso.'))
  }
})

test('a newer notice asks to update the app, and a failed read says so', () => {
  assert.ok(notice({ version: 3, accepted: true }).includes('Atualize o app para usar o Muse.'))
  assert.ok(!notice({ version: 3, accepted: true }).includes('<button'))
  assert.ok(notice(undefined, true).includes('Não foi possível carregar o aviso.'))
})
