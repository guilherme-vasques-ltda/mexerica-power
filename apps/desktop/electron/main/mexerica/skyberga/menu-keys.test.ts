// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { readFocus } from './confirm-policy.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { isMarkedItem, isMenuPath, isWindowInput } from './live-keys.ts'
import { choosesItem, fitsMenu, keyInMenu } from './menu-keys.ts'
import { readWorkSteps } from './work-step.ts'

import type { WorkStep } from './work-step.ts'

const key = (keys: string, more: Record<string, unknown> = {}) =>
  readWorkSteps([{ action: 'keys', keys, ...more }])![0]!
const under = (menu?: string) => () => ({ role: 'AXTextArea', ...(menu !== undefined && { menu }) })
const KEYS = ['return', 'enter', 'space', 'shift+return', 'opt+return', 'shift+space']

/** What the marked item does, by the key that would choose it. */
const ENDS: [string, 'delete' | 'send'][] = [
  ['Message > Move to > Trash', 'delete'],
  ['Ficha > Mover para > Lixo', 'delete'],
  ['Arquivo > Mover para o Lixo', 'delete'],
  ['File > Move to Trash', 'delete'],
  ['Edit > Delete', 'delete'],
  ['Editar > Apagar', 'delete'],
  ['Excluir > Todas', 'delete'],
  ['Delete > All', 'delete'],
  ['Archivo > Trasladar a la papelera', 'delete'],
  ['Fichier > Placer dans la corbeille', 'delete'],
  ['Ablage > In den Papierkorb legen', 'delete'],
  ['File > Sposta nel Cestino', 'delete'],
  ['ファイル > ゴミ箱に入れる', 'delete'],
  [' > Mover para o Lixo', 'delete'],
  [' > Move to Trash', 'delete'],
  [' > Apagar conta', 'delete'],
  [' > Excluir > Todas', 'delete'],
  ['Message > Send', 'send'],
  ['Mensagem > Enviar', 'send'],
  ['Send to > Ana', 'send'],
  ['Enviar para > Ana', 'send'],
  [' > Enviar', 'send'],
]

const PLAIN = [
  'File > Export as > PDF',
  'Ficha > Exportar Como > PDF',
  'Ficha > Marcar como Lida',
  'Ficha > Mover para > Arquivo Morto',
  'File > Print',
  'Arquivo > Imprimir',
  'File > New Window',
  'Arquivo > Nova Janela',
  'Edit > Copy',
  'Editar > Copiar',
  'Edit > Select All',
  'View > Zoom In',
  'Visualizar > Ampliar',
  'Window > Minimize',
  'Janela > compras.txt',
  'Format > Font > Bold',
  'Formatar > Fonte > Negrito',
  'Archivo > Guardar',
  'Fichier > Ouvrir',
  ' > Duplicar',
  ' > Obter Informações',
  ' > Mensal',
  ' > Pesquisar “linha”',
  ' > Ortografia e Gramática > Verificar Documento Agora',
]

test('a key that chooses, with a menu open, is the choice of the marked item and asks when it ends', () => {
  assert.ok(ENDS.length >= 20)
  for (const [menu, ends] of ENDS) {
    for (const keys of KEYS) {
      const step = keyInMenu(key(keys), under(menu))

      assert.deepEqual(step?.direct, { action: 'menu', menu }, `${menu} ${keys}`)
      assert.equal(step.ends, ends, `${menu} ${keys}`)
      assert.deepEqual(step.mark, { ends, what: 'other', to: null }, menu)
      assert.equal(step.marked, false)
    }
  }
})

test('on an item that ends nothing, the key is the choice of it and asks nothing', () => {
  assert.ok(PLAIN.length >= 20)
  for (const menu of PLAIN) {
    for (const keys of KEYS) {
      const step = keyInMenu(key(keys), under(menu))

      assert.deepEqual(step?.direct, { action: 'menu', menu }, `${menu} ${keys}`)
      assert.equal(step.ends, null, `${menu} ${keys}`)
      assert.equal(step.mark, null)
    }
  }
})

test('what the Bot said of the key stays when the item says nothing', () => {
  const said = keyInMenu(
    key('return', { ends: 'delete', what: 'other' }),
    under('Ficha > Arquivar'),
  )

  assert.equal(said?.ends, 'delete')
  assert.deepEqual(said.said, { action: 'keys', keys: 'return', ends: 'delete', what: 'other' })
  // What the item says comes first.
  assert.equal(keyInMenu(key('return', { ends: 'send' }), under(' > Apagar'))?.ends, 'delete')
})

test('with no menu open, or a key that chooses nothing, the step stays as it is', () => {
  for (const keys of [...KEYS, 'cmd+return']) {
    assert.equal(keyInMenu(key(keys), under()), null, keys)
    assert.equal(
      keyInMenu(key(keys), () => null),
      null,
      keys,
    )
    // Nothing marked, or unread: the key is not sent either, and that is for who sends it.
    assert.equal(keyInMenu(key(keys), under('')), null, keys)
  }
  for (const keys of ['down', 'escape', 'tab', 'a', 'cmd+c', 'cmd+delete'])
    assert.equal(keyInMenu(key(keys), under('Edit > Delete')), null, keys)
  const menu = readWorkSteps([{ action: 'menu', menu: 'Edit > Delete' }])![0] as WorkStep

  assert.equal(keyInMenu(menu, under('Edit > Delete')), null)
  assert.ok(['return', 'ENTER', 'shift+space', 'cmd+opt+return'].every(choosesItem))
  assert.ok(!['returns', 'space+a', 'escape', 'cmd+r'].some(choosesItem))
})

test('with a menu open, only what moves the mark goes, and an item by its names', () => {
  const open = 'File > Move to > Trash'

  for (const keys of ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'escape'])
    assert.ok(fitsMenu({ action: 'live_keys', keys }, open), keys)
  for (const keys of [
    ...KEYS,
    'cmd+return',
    'ctrl+return',
    'tab',
    'a',
    'cmd+c',
    'shift+down',
    'cmd+delete',
  ])
    for (const menu of [open, ' > Apagar', ''])
      assert.ok(!fitsMenu({ action: 'live_keys', keys }, menu), `${keys} ${menu}`)
  assert.ok(fitsMenu({ action: 'keys', keys: 'escape' }, open))
  assert.ok(!fitsMenu({ action: 'window_scroll', direction: 'down', amount: 3 }, open))
  assert.ok(!fitsMenu({ action: 'name_text', text: 'a' }, open))
  assert.ok(fitsMenu({ action: 'menu', menu: 'File > Print' }, open))
  assert.ok(fitsMenu({ action: 'menu', menu: ' > Apagar' }, ' > Apagar'))
  assert.ok(!fitsMenu({ action: 'menu', menu: ' > Apagar' }, ' > Abrir'))
  assert.ok(!fitsMenu({ action: 'menu', menu: ' > Apagar' }, ''))
})

test('the marked item of a menu that does not hang from the bar is named with an empty name first', () => {
  for (const menu of [
    ' > Duplicar',
    ' > Mover para > Lixo',
    ' > Pesquisar “linha”',
    ' > a > b > c > d',
  ]) {
    assert.ok(isMarkedItem(menu), menu)
    assert.ok(!isMenuPath(menu), menu)
    assert.ok(isWindowInput({ action: 'menu', menu }), menu)
    // No Bot writes it: it comes only from a key in that menu.
    assert.equal(readWorkSteps([{ action: 'menu', menu }]), null, menu)
  }
  for (const menu of [
    '',
    ' > ',
    '> Duplicar',
    'Duplicar',
    'File > Print',
    ' > a > > b',
    ' > a\n',
    7,
  ])
    assert.ok(!isMarkedItem(menu), String(menu))
  assert.ok(!isMarkedItem(` > ${'a'.repeat(512)}`))
  assert.ok(!isMarkedItem(' > a > b > c > d > e'))
})

test('the guard says the menu that is open along with the control that has the cursor', () => {
  assert.deepEqual(
    readFocus(
      '{"focus":"control","role":"AXTextArea","cursor":"0:0:20","menu":" > Traduzir “linha”"}',
    ),
    { role: 'AXTextArea', cursor: '0:0:20', menu: ' > Traduzir “linha”' },
  )
  assert.deepEqual(readFocus('{"focus":"none","role":"AXWindow","title":"Fichário","menu":""}'), {
    role: 'AXWindow',
    title: 'Fichário',
    menu: '',
  })
  assert.equal(readFocus('{"focus":"none","role":"AXWindow","title":"Fichário"}')?.menu, undefined)
  assert.equal(readFocus('{"focus":"none","role":"AXWindow","menu":7}'), null)
  assert.equal(readFocus(`{"focus":"none","role":"AXWindow","menu":"${'a'.repeat(1025)}"}`), null)
})

/** A Return in Messenger with that menu open, and what left for the app: a key, or an item by name. */
async function returnWith(menu: string | undefined, yes: boolean, keys = 'return') {
  const mac = fakeMac()
  const asked: string[] = []

  mac.windows.Messenger!.key = (now, what) => now.sent.push(what)
  mac.focusOf = () => ({
    role: 'AXWindow',
    title: 'Messenger',
    ...(menu !== undefined && { menu }),
  })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })

  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.kind)
    assert.deepEqual(mac.sent, [], 'nothing goes out before the answer')
    hold.shown(now.id, now.check)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 20)
  })
  const id = randomUUID()
  const list = [
    { action: 'open_app', app: 'Messenger' },
    { action: 'keys', keys },
  ]

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 60_000)

  return { asked, sent: mac.sent, status: report?.status }
}

test('a Return on a marked item that deletes asks first, and the yes presses that item by name', async () => {
  for (const menu of ['Message > Move to > Trash', ' > Apagar conversa']) {
    assert.deepEqual(await returnWith(menu, false), {
      asked: ['delete'],
      sent: [],
      status: 'cancelled',
    })
    const yes = await returnWith(menu, true, 'shift+return')

    assert.deepEqual([yes.asked, yes.sent], [['delete'], [menu]], menu)
  }
})

test('a Return on a marked item of every day presses it by name and asks nothing', async () => {
  for (const menu of ['Message > Mark as Read', ' > Copiar']) {
    const { asked, sent } = await returnWith(menu, true)

    assert.deepEqual([asked, sent], [[], [menu]], menu)
  }
})

test('with a menu open and nothing known to be marked, the Return never leaves', async () => {
  for (const keys of ['return', 'enter', 'space', 'opt+return'])
    for (const yes of [false, true]) {
      const { sent, status } = await returnWith('', yes, keys)

      assert.deepEqual(sent, [], keys)
      assert.notEqual(status, 'done', keys)
    }
  assert.deepEqual((await returnWith(undefined, true)).sent, ['return'])
})
