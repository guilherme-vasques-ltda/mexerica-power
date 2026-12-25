// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  INSTANT_NAVIGATION_POLICY,
  instantScope,
  parseInstantCommand,
  validateInstantUrl,
} from './instant.ts'

test('parses scroll commands in pt-BR and en including page, counts and repeat', () => {
  assert.deepEqual(parseInstantCommand('rola para baixo'), {
    kind: 'scroll',
    direction: 'down',
    unit: 'notches',
    amount: 3,
  })
  assert.deepEqual(parseInstantCommand('Rola pra cima!'), {
    kind: 'scroll',
    direction: 'up',
    unit: 'notches',
    amount: 3,
  })
  assert.deepEqual(parseInstantCommand('desce uma página'), {
    kind: 'scroll',
    direction: 'down',
    unit: 'page',
    amount: 1,
  })
  assert.deepEqual(parseInstantCommand('scroll up a page.'), {
    kind: 'scroll',
    direction: 'up',
    unit: 'page',
    amount: 1,
  })
  assert.deepEqual(parseInstantCommand('scroll down 8'), {
    kind: 'scroll',
    direction: 'down',
    unit: 'notches',
    amount: 8,
  })
  assert.deepEqual(parseInstantCommand('rola para a esquerda'), {
    kind: 'scroll',
    direction: 'left',
    unit: 'notches',
    amount: 3,
  })
  assert.deepEqual(parseInstantCommand('mais um pouco'), {
    kind: 'scroll',
    direction: 'down',
    unit: 'notches',
    amount: 3,
    repeat: true,
  })
  assert.deepEqual(parseInstantCommand('a little more, please'), {
    kind: 'scroll',
    direction: 'down',
    unit: 'notches',
    amount: 3,
    repeat: true,
  })
  assert.equal(parseInstantCommand('scroll down 99'), null)
})

test('parses tabs, zoom, history and find commands in pt-BR and en', () => {
  assert.deepEqual(parseInstantCommand('próxima aba'), { kind: 'tab', action: 'next' })
  assert.deepEqual(parseInstantCommand('previous tab'), { kind: 'tab', action: 'prev' })
  assert.deepEqual(parseInstantCommand('nova aba'), { kind: 'tab', action: 'new' })
  assert.deepEqual(parseInstantCommand('open new tab'), { kind: 'tab', action: 'new' })

  assert.deepEqual(parseInstantCommand('aumenta o zoom'), { kind: 'zoom', action: 'in' })
  assert.deepEqual(parseInstantCommand('zoom out'), { kind: 'zoom', action: 'out' })
  assert.deepEqual(parseInstantCommand('diminui'), { kind: 'zoom', action: 'out' })
  assert.deepEqual(parseInstantCommand('reset zoom'), { kind: 'zoom', action: 'reset' })

  assert.deepEqual(parseInstantCommand('volta'), { kind: 'history', action: 'back' })
  assert.deepEqual(parseInstantCommand('avança'), { kind: 'history', action: 'forward' })
  assert.deepEqual(parseInstantCommand('recarrega'), { kind: 'history', action: 'reload' })
  assert.deepEqual(parseInstantCommand('desfaz'), { kind: 'history', action: 'undo' })
  assert.deepEqual(parseInstantCommand('go back'), { kind: 'history', action: 'back' })

  assert.deepEqual(parseInstantCommand('busca na página'), { kind: 'find' })
  assert.deepEqual(parseInstantCommand('find in page'), { kind: 'find' })
  assert.deepEqual(parseInstantCommand('busca por fatura'), { kind: 'find', query: 'fatura' })
  assert.deepEqual(parseInstantCommand('find "não salvar"'), { kind: 'find', query: 'não salvar' })
  assert.equal(parseInstantCommand(`find ${'a'.repeat(201)}`), null)
})

test('parses clear, local control, open app, open URL and click label', () => {
  assert.deepEqual(parseInstantCommand('limpa a tela'), { kind: 'clear' })
  assert.deepEqual(parseInstantCommand('clear'), { kind: 'clear' })
  assert.deepEqual(parseInstantCommand('pausa, por favor'), { kind: 'control', action: 'pause' })
  assert.deepEqual(parseInstantCommand('para!'), { kind: 'control', action: 'pause' })
  assert.deepEqual(parseInstantCommand('continua'), { kind: 'control', action: 'resume' })
  assert.deepEqual(parseInstantCommand('encerrar'), { kind: 'control', action: 'stop' })
  assert.deepEqual(parseInstantCommand('cancel'), { kind: 'control', action: 'cancel' })

  assert.deepEqual(parseInstantCommand('abre o Safari'), { kind: 'open_app', app: 'Safari' })
  assert.deepEqual(parseInstantCommand('open Mail'), { kind: 'open_app', app: 'Mail' })
  assert.deepEqual(parseInstantCommand('abre example.com'), {
    kind: 'open_url',
    url: 'https://example.com/',
    raw: 'example.com',
  })
  assert.deepEqual(parseInstantCommand('open https://example.org/docs?q=1'), {
    kind: 'open_url',
    url: 'https://example.org/docs?q=1',
    raw: 'https://example.org/docs?q=1',
  })

  assert.deepEqual(parseInstantCommand('clica em Salvar'), {
    kind: 'click_label',
    query: 'Salvar',
    quoted: false,
  })
  assert.deepEqual(parseInstantCommand('clica no botão Stop'), {
    kind: 'click_label',
    query: 'Stop',
    quoted: false,
    roleHint: 'button',
  })
  assert.deepEqual(parseInstantCommand('seleciona a aba Fotos'), {
    kind: 'click_label',
    query: 'Fotos',
    quoted: false,
    roleHint: 'tab',
  })
  assert.deepEqual(parseInstantCommand('click "Save"'), {
    kind: 'click_label',
    query: 'Save',
    quoted: true,
  })
})

test('takes the article off the name of what to open, in pt-BR and en', () => {
  for (const [text, app] of [
    ['abre as notas', 'notas'],
    ['Abra as Notas.', 'Notas'],
    ['abre os lembretes', 'lembretes'],
    ['abrir o calendário, por favor', 'calendário'],
    ['abre o YouTube', 'YouTube'],
    ['open the calendar', 'calendar'],
    ['open Chrome, please', 'Chrome'],
    ['open 1Password', '1Password'],
    ['abre o OneDrive', 'OneDrive'],
  ] as const)
    assert.deepEqual(parseInstantCommand(text), { kind: 'open_app', app }, text)
})

test('a larger request that starts with "open" is left whole', () => {
  for (const text of [
    'abre 3 abas',
    'abre três abas',
    'abre mais uma aba',
    'abre as notas e escreve comprar leite',
    'abre as notas, escreve comprar leite',
    'abre o YouTube e procura receita de bolo',
    'abre o Chrome depois o Mail',
    'open 3 tabs',
    'open two windows',
    'open Notes and write buy milk',
    'open YouTube then search for a cake recipe',
  ])
    assert.equal(parseInstantCommand(text), null, text)
})

test('flags unsafe URLs explicitly as invalid_url instead of falling through or opening', () => {
  const scriptScheme = 'javascript'

  for (const bad of [
    `${scriptScheme}:alert(1)`,
    'file:///etc/passwd',
    'data:text/html,hi',
    'https://user:pass@example.com/',
    'https://user@example.com/',
    'ftp://example.com/file',
  ]) {
    assert.deepEqual(validateInstantUrl(bad), { ok: false, error: 'quick_url_invalid' })
    assert.deepEqual(parseInstantCommand(`abre ${bad}`), { kind: 'invalid_url', raw: bad })
  }
})

test('rejects conditionals, questions, negations, multi-verb, HTML and overlong inputs', () => {
  const rejected = [
    '',
    '   ',
    'se der rola',
    'rola e depois abre o Safari',
    'talvez volta',
    'rola?',
    'pode rolar para baixo',
    'clica em Salvar amanhã',
    'clica em Salvar, Maria',
    'não clica em Salvar',
    'cancela o envio',
    'if possible scroll down',
    'scroll down and open Mail',
    '<b>rola para baixo</b>',
    'clica em "Salvar',
    'rola para baixo\nnova aba',
    'a'.repeat(241),
  ]

  for (const text of rejected) {
    assert.equal(parseInstantCommand(text), null, `expected null for: ${JSON.stringify(text)}`)
  }
})

test('classifies scopes cleanly for Option B (light navigation allowed in Show me)', () => {
  assert.equal(INSTANT_NAVIGATION_POLICY, 'allow_navigation_in_show')
  assert.equal(instantScope({ kind: 'clear' }), 'always')
  assert.equal(instantScope({ kind: 'control', action: 'stop' }), 'always')
  assert.equal(
    instantScope({ kind: 'scroll', direction: 'down', unit: 'notches', amount: 3 }),
    'navigation',
  )
  assert.equal(instantScope({ kind: 'tab', action: 'next' }), 'navigation')
  assert.equal(instantScope({ kind: 'zoom', action: 'in' }), 'navigation')
  assert.equal(instantScope({ kind: 'find' }), 'navigation')
  assert.equal(instantScope({ kind: 'history', action: 'back' }), 'navigation')
  assert.equal(instantScope({ kind: 'history', action: 'undo' }), 'act')
  assert.equal(instantScope({ kind: 'open_app', app: 'Safari' }), 'act')
  assert.equal(
    instantScope({ kind: 'open_url', url: 'https://example.com/', raw: 'example.com' }),
    'act',
  )
  assert.equal(instantScope({ kind: 'click_label', query: 'Save', quoted: false }), 'act')
})
