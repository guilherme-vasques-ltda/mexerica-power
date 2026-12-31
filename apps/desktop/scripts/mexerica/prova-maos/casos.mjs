// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Each thing a hand does, what comes before it and how to tell that it happened.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

import {
  AJUSTES,
  C,
  CHROME,
  clip,
  EDITOR,
  FINDER,
  finderSel,
  FRASE,
  frente,
  got,
  K,
  nota,
  NOTAS,
  olho,
  PASTA,
  pasta,
  sh,
  site,
  T,
  textoNota,
  until,
  ver,
  visto,
  vista,
  wait,
} from './apps.mjs'
import { chrome } from './casos-chrome.mjs'

const salvo = (nome) =>
  ['Desktop', 'Documents'].some((pasta) =>
    readdirSync(process.env.HOME + '/' + pasta).some((f) => f.startsWith(nome)),
  )

export const casos = [
  ...chrome,
  {
    app: 'Notas',
    nome: 'trocar de app',
    antes: async () => {
      await frente(NOTAS)
      await frente(CHROME)
    },
    passos: () => [{ action: 'switch_app', app: 'Notas' }],
    valeu: () => until(() => olho('frente') === NOTAS),
  },
  {
    app: 'Notas',
    nome: 'nova nota e escrever',
    antes: nota,
    passos: () => [K('cmd+n'), { action: 'type', role: 'AXTextArea', text: FRASE }],
    valeu: () => until(() => textoNota().includes(FRASE)),
  },
  {
    app: 'Notas',
    nome: 'menu do programa',
    antes: nota,
    passos: () => [
      { action: 'menu', menu: 'Arquivo > Nova Nota' },
      { action: 'type', role: 'AXTextArea', text: 'menu ok' },
    ],
    valeu: () => until(() => textoNota() === 'menu ok'),
  },
  {
    app: 'Notas',
    nome: 'clicar em botão',
    antes: nota,
    passos: () => [C('AXButton', 'Nova nota')],
    valeu: () => until(() => ver(NOTAS).some((n) => n.role === 'AXTextArea') && textoNota() === ''),
  },
  {
    app: 'Notas',
    nome: 'Enter',
    antes: nota,
    passos: () => [
      K('cmd+n'),
      { action: 'type', role: 'AXTextArea', text: 'um' },
      K('return'),
      { action: 'type', role: 'AXTextArea', text: 'dois' },
    ],
    valeu: () => until(() => textoNota() === 'um\ndois'),
  },
  {
    app: 'Notas',
    nome: 'apagar',
    antes: nota,
    passos: () => [K('cmd+n'), { action: 'type', role: 'AXTextArea', text: 'maçãs' }, K('delete')],
    valeu: () => until(() => textoNota() === 'maçã'),
  },
  {
    app: 'Notas',
    nome: 'selecionar, copiar e colar',
    antes: async () => {
      await nota()
      clip('x')
    },
    passos: () => [
      K('cmd+n'),
      { action: 'type', role: 'AXTextArea', text: 'pão ' },
      K('cmd+a'),
      K('cmd+c'),
      K('right'),
      K('cmd+v'),
    ],
    valeu: () => until(() => textoNota().startsWith('pão pão') && clip().startsWith('pão')),
  },
  {
    app: 'Editor',
    nome: 'salvar',
    antes: async () => {
      visto.arquivo = '/tmp/recado' + Date.now() + '.txt'
      writeFileSync(visto.arquivo, '')
      await frente(EDITOR, visto.arquivo)
      await wait(800)
    },
    passos: () => [
      { action: 'type', role: 'AXTextArea', text: FRASE },
      K('cmd+s', { what: 'note' }),
    ],
    valeu: () => until(() => readFileSync(visto.arquivo, 'utf8') === FRASE),
  },
  {
    app: 'Editor',
    nome: 'salvar documento novo com nome',
    antes: async () => {
      sh('/usr/bin/pkill', '-x', 'TextEdit')
      await frente(CHROME)
      visto.arquivo = 'recado' + Date.now()
    },
    passos: () => [
      { action: 'open_app', app: 'TextEdit' },
      K('cmd+n'),
      { action: 'type', role: 'AXTextArea', text: FRASE },
      { action: 'menu', menu: 'Arquivo > Salvar' },
      T('Salvar Como:', visto.arquivo),
      C('AXButton', 'Salvar'),
    ],
    valeu: () => until(() => salvo(visto.arquivo)),
  },
  {
    app: 'Finder',
    nome: 'clicar em arquivo',
    antes: pasta,
    passos: () => [C('AXImage', 'ação.txt')],
    valeu: () => until(() => finderSel().length > 0),
  },
  {
    app: 'Finder',
    nome: 'clicar em outro arquivo',
    antes: pasta,
    passos: () => [C('AXImage', 'ação.txt'), C('AXImage', 'zebra.txt')],
    valeu: () => until(() => finderSel().length === 1 && finderSel()[0].includes('zebra')),
  },
  ...[
    ['na lista', 'Nlsv'],
    ['nas colunas', 'clmv'],
  ].map(([onde, modo]) => ({
    app: 'Finder',
    nome: 'clicar em outro arquivo ' + onde,
    antes: async () => {
      await vista(modo)
      await pasta()
    },
    passos: () => [C('AXTextField', 'ação.txt'), C('AXTextField', 'zebra.txt')],
    valeu: () =>
      until(() => {
        const s = finderSel()
        return s.some((x) => x.includes('zebra')) && !s.some((x) => x.normalize('NFC').includes('ação'))
      }),
  })),
  {
    app: 'Finder',
    nome: 'lateral não vira escolha',
    antes: async () => {
      await vista('icnv')
      await pasta()
    },
    passos: () => [C('AXStaticText', 'Documentos')],
    valeu: () => true,
  },
  {
    app: 'Finder',
    nome: 'clique duplo abre pasta',
    antes: async () => {
      await vista('icnv')
      await pasta()
    },
    passos: () => [C('AXImage', 'Destino', 'double_click')],
    valeu: () => until(() => ver(FINDER)[0]?.title === 'Destino'),
  },
  {
    app: 'Finder',
    nome: 'botão direito',
    antes: pasta,
    passos: () => [C('AXImage', 'ação.txt', 'right_click')],
    valeu: () => until(() => ver(FINDER).some((n) => n.role === 'AXMenu')),
  },
  {
    app: 'Finder',
    nome: 'arrastar para pasta',
    antes: pasta,
    passos: () => [
      {
        action: 'drag',
        role: 'AXImage',
        label: 'ação.txt',
        to_role: 'AXImage',
        to_label: 'Destino',
      },
    ],
    valeu: () => until(() => existsSync(PASTA + '/Destino/ação.txt'), 6000),
  },
  {
    app: 'Finder',
    nome: 'rolar',
    antes: () => pasta(60),
    passos: () => [{ action: 'window_scroll', direction: 'down', amount: 5 }],
    valeu: () => {
      const v = ver(FINDER)
        .filter((n) => n.role === 'AXScrollBar')
        .map((n) => Number(n.value))
      return v.some((x) => x > 0)
    },
  },
  {
    app: 'Finder',
    nome: 'renomear',
    antes: pasta,
    passos: () => [K('cmd+a'), K('cmd+shift+n')],
    valeu: () =>
      until(() => readdirSync(PASTA).some((f) => /sem título/i.test(f.normalize('NFC')))),
  },
  {
    app: 'Finder',
    nome: 'nova aba e trocar',
    antes: pasta,
    passos: () => [K('cmd+t'), K('ctrl+tab')],
    valeu: () =>
      until(
        () =>
          ver(FINDER).filter((n) => n.role === 'AXRadioButton' || n.role === 'AXTabButton')
            .length >= 2 && ver(FINDER)[0]?.title === 'Prova',
      ),
  },
  {
    app: 'Finder',
    nome: 'menu do programa',
    antes: pasta,
    passos: () => [{ action: 'menu', menu: 'Arquivo > Nova Pasta' }],
    valeu: () =>
      until(() => readdirSync(PASTA).some((f) => /sem título/i.test(f.normalize('NFC')))),
  },
  {
    app: 'Ajustes',
    nome: 'abrir',
    antes: async () => {
      sh('/usr/bin/pkill', '-x', 'System Settings')
      await frente(FINDER)
    },
    passos: () => [{ action: 'open_app', app: 'Ajustes do Sistema' }],
    valeu: () => until(() => olho('frente') === AJUSTES),
  },
  {
    app: 'Ajustes',
    nome: 'buscar',
    antes: () => frente(AJUSTES),
    passos: () => [T('Buscar', 'relógio')],
    valeu: () => until(() => ver(AJUSTES).some((n) => n.value === 'relógio')),
  },
  {
    app: 'Ajustes',
    nome: 'clicar em item',
    antes: () => frente(AJUSTES),
    passos: () => [C('AXStaticText', 'Geral')],
    valeu: () => until(() => ver(AJUSTES)[0]?.title === 'Geral'),
  },
  {
    app: 'Ajustes',
    nome: 'rolar',
    antes: () => frente(AJUSTES),
    passos: () => [{ action: 'window_scroll', direction: 'down', amount: 5 }],
    valeu: () => ver(AJUSTES).some((n) => n.role === 'AXScrollBar' && Number(n.value) > 0),
  },
]

const MODELO = JSON.parse(readFileSync(new URL('modelo.json', import.meta.url), 'utf8'))
const M = (id, app, antes, valeu) => ({
  app,
  nome: 'pedido ' + id,
  antes,
  passos: () => MODELO[id].steps,
  valeu,
})
/** What people asked for in Portuguese, as the steps a model chose from the tool's description. */
export const pedidos = [
  M('C1', 'Chrome', site, () => got('clique')),
  M('C2', 'Chrome', site, () => got('link')),
  M('C3', 'Chrome', site, () => got('duplo')),
  M('C4', 'Chrome', site, () => got('direito')),
  M('C5', 'Chrome', site, () => got('solto', 'destino')),
  M('C6', 'Chrome', site, () => got('rolou')),
  M('C7', 'Chrome', site, () => got('uf', 'Paraná')),
  M(
    'C8',
    'Chrome',
    site,
    async () =>
      (await got('texto:nome', 'João Conceição')) && (await got('texto:cidade', 'Maceió')),
  ),
  M('C9', 'Chrome', site, () => got('busca', 'maçã')),
  M('N1', 'Notas', nota, () =>
    until(() => textoNota() === 'Reunião amanhã às três, não esquecer o pão de açúcar'),
  ),
  M('N2', 'Notas', site, () => until(() => textoNota() === 'ligação com a Conceição às 9h')),
  M('F1', 'Finder', pasta, () => until(() => finderSel().length > 0)),
  M('F2', 'Finder', pasta, () => until(() => ver(FINDER)[0]?.title === 'Destino')),
  M('F3', 'Finder', pasta, () => until(() => existsSync(PASTA + '/Destino/ação.txt'), 6000)),
]
