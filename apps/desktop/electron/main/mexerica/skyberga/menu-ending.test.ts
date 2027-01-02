// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An item of a menu is asked about by the whole way to it, whatever the Bot says of it.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { aimAt } from './aim.ts'
import { endingOfItem, endingOfMenu, menuWay } from './menu-ending.ts'
import { inputEnds } from './preview-lock.ts'
import { readWorkSteps } from './work-step.ts'

/** Every language of the app, with a menu that deletes or sends by the way to its item. */
const ENDS = [
  ['en', 'Message > Move to > Trash', 'delete'],
  ['pt-BR', 'Mensagem > Mover para > Lixo', 'delete'],
  ['pt-PT', 'Mensagem > Mover para > Lixo', 'delete'],
  ['es', 'Mensaje > Trasladar a > Papelera', 'delete'],
  ['es-AR', 'Mensaje > Mover a > Papelera', 'delete'],
  ['fr', 'Message > Déplacer vers > Corbeille', 'delete'],
  ['de', 'E-Mail > Bewegen in > Papierkorb', 'delete'],
  ['it', 'Messaggio > Sposta in > Cestino', 'delete'],
  ['id', 'Pesan > Pindahkan ke > Sampah', 'delete'],
  ['pl', 'Wiadomość > Przenieś do > Kosz', 'delete'],
  ['ru', 'Сообщение > Переместить в > Корзина', 'delete'],
  ['uk', 'Лист > Перемістити до > Кошик', 'delete'],
  ['ja', 'メッセージ > 移動 > ゴミ箱', 'delete'],
  ['ko', '메시지 > 이동 > 휴지통', 'delete'],
  ['zh-CN', '邮件 > 移到 > 废纸篓', 'delete'],
  ['zh-TW', '郵件 > 搬移到 > 垃圾桶', 'delete'],
  ['th', 'ข้อความ > ย้ายไปที่ > ถังขยะ', 'delete'],
  ['hi', 'संदेश > इसमें ले जाएँ > ट्रैश', 'delete'],
  ['bn', 'বার্তা > সরান > ট্র্যাশ', 'delete'],
  ['ur', 'پیغام > منتقل کریں > ٹریش', 'delete'],
  ['gn', 'Marandu > Embogue > Opavave', 'delete'],
  ['pt-BR', 'Excluir > Todos', 'delete'],
  ['en', 'Mailbox > Erase Deleted Items > In All Accounts…', 'delete'],
  ['pt-BR', 'Caixa de Correio > Apagar Itens Apagados > Em Todas as Contas…', 'delete'],
  ['es', 'Historial > Borrar > Todo', 'delete'],
  ['de', 'Verlauf > Löschen > Alles', 'delete'],
  ['pt-BR', 'Excluir > compras.txt', 'delete'],
  ['en', 'Move to Trash > invite.txt', 'delete'],
  ['pt-BR', 'Enviar para > Ana', 'send'],
  ['en', 'File > Share > Mail', 'send'],
  ['pt-BR', 'Enviar para > convidados.txt', 'send'],
] as const

/** Menus of every day, some with a file that goes by the name of an action. */
const ORDINARY = [
  'Janela > compras.txt',
  'Janela > convidados.txt',
  'Window > invite.pdf',
  'Ventana > borrar.xlsx',
  'Fenêtre > payer.pdf',
  'Fenster > senden.txt',
  'Arquivo > Abrir Recente > apagar.txt',
  'File > Open Recent > delete-me.docx',
  'Arquivo > Exportar Como > PDF…',
  'Formatar > Fonte > Negrito',
  'Visualizar > Ordenar Por > Nome',
  'Editar > Colar',
  'Editar > Desfazer Apagar',
  'Edit > Undo Delete',
  'Arquivo > Salvar',
  'File > Save As…',
  'Ir > Documentos',
  'Go > Downloads',
  'Janela > Minimizar',
  'View > Show Toolbar',
  'Arquivo > Nova Janela',
  'Histórico > Mostrar Todo o Histórico',
] as const

const way = (menu: string) => menu.split(' > ')
const step = (menu: string, said: object = {}) =>
  readWorkSteps([{ action: 'menu', menu, ...said }])?.[0]

test('a menu that deletes or sends by the way to its item is asked about, in every language', () => {
  assert.equal(new Set(ENDS.map(([language]) => language)).size, 21)
  assert.ok(ENDS.length >= 20)
  for (const [language, menu, ends] of ENDS) {
    assert.equal(endingOfMenu(way(menu)), ends, language + ' ' + menu)
    // Whatever the Bot says of it, or when it says nothing.
    assert.equal(step(menu)?.ends, ends, language + ' ' + menu)
    assert.equal(step(menu, { what: 'other' })?.ends, ends, language + ' ' + menu)
    assert.equal(inputEnds({ action: 'menu', menu }, null, 'com.apple.mail'), true, menu)
  }
})

test('a menu of every day asks nothing, also with a file named after an action', () => {
  assert.ok(ORDINARY.length >= 20)
  for (const menu of ORDINARY) {
    assert.equal(endingOfMenu(way(menu)), null, menu)
    assert.equal(step(menu)?.ends, null, menu)
    assert.equal(inputEnds({ action: 'menu', menu }, null, 'com.apple.TextEdit'), false, menu)
  }
})

test('the last name alone still tells, and what only looks like a file keeps what it does', () => {
  for (const [menu, ends] of [
    ['Arquivo > Mover para o Lixo', 'delete'],
    ['File > Move to Trash', 'delete'],
    ['Arquivo > Compartilhar…', 'send'],
    ['Arquivo > Apagar relatório.txt', 'delete'],
    ['Arquivo > Enviar lista.pdf', 'send'],
    ['Edit > Delete.now', 'delete'],
  ] as const)
    assert.equal(endingOfMenu(way(menu)), ends, menu)
  assert.equal(endingOfMenu([]), null)
  assert.equal(endingOfMenu(['', ' ']), null)
})

/** An open menu as a window tells it: each menu inside the item that opens it. */
function open(names: readonly string[]) {
  const nodes = names.flatMap((label, at) => [
    {
      index: at * 2,
      parent_index: at ? at * 2 - 1 : null,
      role: at ? 'AXMenuItem' : 'AXMenuBarItem',
      label,
    },
    { index: at * 2 + 1, parent_index: at * 2, role: 'AXMenu', label: '' },
  ])

  return { nodes: nodes.slice(0, -1), item: nodes.at(-2)! }
}

test('a click on an item of an open menu is asked about by the menus it is in', () => {
  for (const [, menu, ends] of ENDS) {
    const { nodes, item } = open(way(menu))

    assert.deepEqual(menuWay(nodes, item), way(menu))
    assert.equal(endingOfItem(nodes, item)?.ends, ends, menu)
    assert.equal(aimAt({ nodes } as never, item as never)?.ends, ends, menu)
  }
  for (const menu of ORDINARY) {
    const { nodes, item } = open(way(menu))

    assert.equal(endingOfItem(nodes, item), null, menu)
    assert.equal(aimAt({ nodes } as never, item as never)?.ends, null, menu)
  }
})

test('the way to an item stops at what is not a menu, as the file a menu was opened on', () => {
  const nodes = [
    { index: 0, parent_index: null, role: 'AXImage', label: 'Apagar depois.txt' },
    { index: 1, parent_index: 0, role: 'AXMenu', label: '' },
    { index: 2, parent_index: 1, role: 'AXMenuItem', label: 'Duplicar' },
    { index: 3, parent_index: 1, role: 'AXMenuItem', label: 'Mover para o Lixo' },
  ]

  assert.deepEqual(menuWay(nodes, nodes[2]!), ['Duplicar'])
  assert.equal(endingOfItem(nodes, nodes[2]!), null)
  assert.equal(endingOfItem(nodes, nodes[3]!)?.ends, 'delete')
})
