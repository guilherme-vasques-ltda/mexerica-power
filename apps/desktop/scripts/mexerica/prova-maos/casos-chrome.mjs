// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a hand does in Chrome, and how the page tells that it happened.
import { C, clip, FRASE, got, K, lastOf, site, T, visto, wait } from './apps.mjs'

export const chrome = [
  {
    app: 'Chrome',
    nome: 'clicar em botão',
    antes: site,
    passos: () => [C('AXButton', 'Confirmar leitura')],
    valeu: () => got('clique'),
  },
  {
    app: 'Chrome',
    nome: 'clicar em link',
    antes: site,
    passos: () => [C('AXLink', 'Ver detalhes')],
    valeu: () => got('link'),
  },
  {
    app: 'Chrome',
    nome: 'link chamado de botão',
    antes: site,
    passos: () => [C('AXButton', 'Ver detalhes')],
    valeu: () => got('link'),
  },
  {
    app: 'Chrome',
    nome: 'marcar caixa',
    antes: site,
    passos: () => [C('AXCheckBox', 'Aceito os termos')],
    valeu: () => got('aceito', 'true'),
  },
  {
    app: 'Chrome',
    nome: 'clique duplo',
    antes: site,
    passos: () => [C('AXButton', 'Abrir cartão', 'double_click')],
    valeu: () => got('duplo'),
  },
  {
    app: 'Chrome',
    nome: 'botão direito',
    antes: site,
    passos: () => [C('AXButton', 'Arquivo de março', 'right_click')],
    valeu: () => got('direito'),
  },
  {
    app: 'Chrome',
    nome: 'arrastar',
    antes: site,
    passos: () => [
      {
        action: 'drag',
        role: 'AXButton',
        label: 'Cartão azul',
        to_role: 'AXButton',
        to_label: 'Coluna pronto',
      },
    ],
    valeu: () => got('solto', 'destino'),
  },
  {
    app: 'Chrome',
    nome: 'rolar a página',
    antes: site,
    passos: () => [{ action: 'window_scroll', direction: 'down', amount: 5 }],
    valeu: () => got('rolou'),
  },
  {
    app: 'Chrome',
    nome: 'rolar uma lista',
    antes: site,
    passos: () => [
      { action: 'scroll', role: 'AXList', label: 'Lista de cidades', direction: 'down', amount: 3 },
    ],
    valeu: () => got('caixa'),
  },
  {
    app: 'Chrome',
    nome: 'escolher em lista suspensa',
    antes: site,
    passos: () => [C('AXPopUpButton', 'Estado'), C('AXMenuItem', 'Paraná')],
    valeu: () => got('uf', 'Paraná'),
  },
  {
    app: 'Chrome',
    nome: 'menu do programa',
    antes: site,
    passos: () => [{ action: 'menu', menu: 'Arquivo > Nova guia' }],
    valeu: () => got('visivel', 'hidden'),
  },
  {
    app: 'Chrome',
    nome: 'escrever com acento',
    antes: site,
    passos: () => [T('Nome completo', FRASE)],
    valeu: () => got('texto:nome', FRASE),
  },
  {
    app: 'Chrome',
    nome: 'escrever em campo grande',
    antes: site,
    passos: () => [T('Recado', FRASE + '\n' + FRASE, 'AXTextArea')],
    valeu: () => got('texto:recado', FRASE + '\n' + FRASE),
  },
  {
    app: 'Chrome',
    nome: 'Enter busca',
    antes: site,
    passos: () => [T('Buscar', 'maçã'), K('return', { what: 'form' })],
    valeu: () => got('busca', 'maçã'),
  },
  {
    app: 'Chrome',
    nome: 'Tab',
    antes: site,
    passos: () => [C('AXTextField', 'Nome completo'), K('tab')],
    valeu: () => got('foco', 'cidade'),
  },
  {
    app: 'Chrome',
    nome: 'Esc',
    antes: site,
    passos: () => [C('AXTextField', 'Nome completo'), K('escape')],
    valeu: () => got('tecla', 'Escape'),
  },
  {
    app: 'Chrome',
    nome: 'apagar',
    antes: site,
    passos: () => [T('Nome completo', 'abc'), K('delete')],
    valeu: () => got('texto:nome', 'ab'),
  },
  {
    app: 'Chrome',
    nome: 'selecionar tudo e trocar',
    antes: site,
    passos: () => [T('Nome completo', 'velho'), K('cmd+a'), T('Nome completo', 'ação')],
    valeu: async () => {
      await wait(300)
      return lastOf('texto:nome') === 'ação'
    },
  },
  {
    app: 'Chrome',
    nome: 'copiar e colar',
    antes: async () => {
      await site()
      clip('x')
    },
    passos: () => [
      T('Nome completo', 'São João'),
      K('cmd+a'),
      K('cmd+c'),
      C('AXTextField', 'Cidade'),
      K('cmd+v'),
    ],
    valeu: async () => (await got('texto:cidade', 'São João')) && clip() === 'São João',
  },
  {
    app: 'Chrome',
    nome: 'trocar de aba',
    antes: async () => {
      await site()
      const a = visto.pagina
      await site()
      visto.pagina = a
    },
    passos: () => [K('ctrl+shift+tab')],
    valeu: () => got('visivel', 'visible'),
  },
]
