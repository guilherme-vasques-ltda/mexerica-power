import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ANCHOR_LIMITS,
  anchorAt,
  foldText,
  isAnchorable,
  locate,
  locateIn,
  markdownText,
} from './anchor.ts'

const passage = (text: string, quote: string, from = 0) => {
  const start = text.indexOf(quote, from)

  assert.ok(start >= 0, `missing ${quote}`)

  return anchorAt(text, start, start + quote.length)
}

test('keeps the quote with a little text before and after it', () => {
  const text = 'O checkout aceita Pix e cartão. O frete é grátis acima de R$ 200.'
  const anchor = passage(text, 'frete é grátis')

  assert.equal(anchor.quote, 'frete é grátis')
  assert.equal(anchor.prefix, 'checkout aceita Pix e cartão. O ')
  assert.equal(anchor.suffix, ' acima de R$ 200.')
  assert.ok(anchor.prefix.length <= ANCHOR_LIMITS.context)
})

test('finds the passage again after text is added or removed around it', () => {
  const before = 'Intro.\n\nO frete é grátis acima de R$ 200.\n\nFim.'
  const anchor = passage(before, 'frete é grátis')
  const after = '# Novo título\n\nUma seção nova inteira.\n\nO frete é grátis acima de R$ 200.'
  const found = locate(after, anchor)

  assert.ok(found)
  assert.equal(after.slice(found.start, found.end), 'frete é grátis')
})

test('survives changes of spacing and Markdown marks', () => {
  const anchor = passage('O frete é grátis acima de R$ 200.', 'frete é grátis')
  const after = 'O **frete  é\ngrátis** acima de R$ 200.'
  const found = locate(after, anchor)

  assert.ok(found)
  assert.equal(after.slice(found.start, found.end), 'frete  é\ngrátis')
})

test('picks the occurrence whose surroundings match when the quote repeats', () => {
  const text = 'Passo 1: revisar o texto. Passo 2: revisar o texto e publicar.'
  const second = passage(text, 'revisar o texto', 20)
  const edited = 'Antes de tudo. ' + text
  const found = locate(edited, second)

  assert.ok(found)
  assert.equal(found.start, edited.indexOf('revisar o texto', 'Antes de tudo. '.length + 20))
})

test('a passage that was removed or rewritten is loose', () => {
  const anchor = passage('O frete é grátis acima de R$ 200.', 'frete é grátis')

  assert.equal(locate('O frete custa R$ 15.', anchor), null)
  assert.equal(locate('', anchor), null)
})

test('a selection without letters or digits cannot hold a comment', () => {
  assert.equal(isAnchorable('  — ** '), false)
  assert.equal(isAnchorable('ok'), true)
  assert.equal(locate('texto', { quote: '***', prefix: '', suffix: '' }), null)
})

test('a long selection keeps only the first characters of the quote', () => {
  const text = 'a'.repeat(ANCHOR_LIMITS.quote + 500)
  const anchor = anchorAt(text, 0, text.length)

  assert.equal(anchor.quote.length, ANCHOR_LIMITS.quote)
})

test('reads Markdown the way it renders: link targets and image addresses are hidden', () => {
  const markdown = 'Veja [o guia](https://exemplo.com/guia) e ![logo](a.png) <https://x.com> agora.'
  const plain = markdownText(markdown)

  assert.ok(!plain.includes('exemplo.com'))
  assert.ok(!plain.includes('a.png'))
  assert.ok(!plain.includes('x.com'))
  assert.ok(locate(plain, { quote: 'o guia e logo agora', prefix: 'Veja ', suffix: '.' }))
})

test('letters outside English count, and lower or upper case does not matter', () => {
  const anchor = { quote: 'Ação RÁPIDA', prefix: '', suffix: '' }

  assert.ok(locate('Uma ação rápida 日本語', anchor))
  assert.ok(locate('価格は日本語で', { quote: '日本語', prefix: '価格は', suffix: 'で' }))
})

test('the number of an ordered list item is not part of the text, as when rendered', () => {
  const markdown = '1. Ajustar a lista\n2. Revisar o texto\n   10) Testar no celular'
  const anchor = { quote: 'lista Revisar', prefix: 'Ajustar a ', suffix: ' o texto' }

  assert.equal(locate(markdown, anchor), null)
  assert.ok(locate(markdownText(markdown), anchor))
  assert.ok(locate(markdownText(markdown), { quote: 'texto Testar', prefix: '', suffix: '' }))
})

test('entities read as the character they show', () => {
  const markdown = 'Pão &amp; queijo, 5 &lt; 6 e caf&#233; &#x2014; pronto'
  const plain = markdownText(markdown)

  assert.equal(plain, 'Pão & queijo, 5 < 6 e café — pronto')
  assert.equal(locate(markdown, { quote: 'Pão & queijo', prefix: '', suffix: '' }), null)
  assert.ok(locate(plain, { quote: 'Pão & queijo', prefix: '', suffix: '' }))
  assert.ok(locate(plain, { quote: 'café', prefix: '', suffix: '' }))
})

test('the opening line of a code fence is not part of the text', () => {
  const markdown = 'Antes\n```ts\nconst x = 1\n```\n~~~python\nprint(x)\n~~~'
  const anchor = { quote: 'Antes const x', prefix: '', suffix: '' }

  assert.equal(locate(markdown, anchor), null)
  assert.ok(locate(markdownText(markdown), anchor))
  assert.ok(locate(markdownText(markdown), { quote: '1 print', prefix: '', suffix: '' }))
})

test('a text folded once finds every anchor as locate does', () => {
  const text = 'O checkout aceita Pix e cartão. O frete é grátis acima de R$ 200.'
  const folded = foldText(text)

  for (const quote of ['checkout', 'frete é grátis', 'R$ 200', 'boleto'])
    assert.deepEqual(
      locateIn(folded, { quote, prefix: '', suffix: '' }),
      locate(text, { quote, prefix: '', suffix: '' }),
    )
})
