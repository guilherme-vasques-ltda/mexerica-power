// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Closed pt-BR and en phrase tables and word guards for Skyberga Quick instant commands.

export const OPEN_VERBS = ['abre', 'abra', 'abrir', 'open', 'launch'] as const

export const ARTICLES = ['the', 'o', 'a', 'os', 'as'] as const

export const COUNTED_THINGS =
  /^(?:\d+|um|uma|dois|duas|tres|quatro|cinco|mais|an|two|three|four|five|another) /u

export const CLEAR_PHRASES = new Set([
  'limpa',
  'limpar',
  'limpa a tela',
  'limpar a tela',
  'limpa tela',
  'limpa isso',
  'limpar isso',
  'limpa desenhos',
  'limpar desenhos',
  'limpa os desenhos',
  'limpar os desenhos',
  'apaga desenhos',
  'apagar desenhos',
  'apaga os desenhos',
  'apagar os desenhos',
  'clear',
  'clear screen',
  'clear the screen',
  'clear drawings',
  'clear annotations',
  'clear this',
])

export const TAB_PHRASES: Readonly<Record<string, 'next' | 'prev' | 'new'>> = Object.freeze({
  'proxima aba': 'next',
  'aba seguinte': 'next',
  'next tab': 'next',
  'aba anterior': 'prev',
  'volta aba': 'prev',
  'voltar aba': 'prev',
  'previous tab': 'prev',
  'prev tab': 'prev',
  'nova aba': 'new',
  'abre nova aba': 'new',
  'abrir nova aba': 'new',
  'abre uma nova aba': 'new',
  'abrir uma nova aba': 'new',
  'new tab': 'new',
  'open new tab': 'new',
  'open a new tab': 'new',
})

export const ZOOM_PHRASES: Readonly<Record<string, 'in' | 'out' | 'reset'>> = Object.freeze({
  'aumenta o zoom': 'in',
  'aumentar o zoom': 'in',
  'aumenta zoom': 'in',
  'aumentar zoom': 'in',
  'mais zoom': 'in',
  'zoom in': 'in',
  'diminui o zoom': 'out',
  'diminuir o zoom': 'out',
  'diminui zoom': 'out',
  'diminuir zoom': 'out',
  diminui: 'out',
  'menos zoom': 'out',
  'zoom out': 'out',
  'reseta o zoom': 'reset',
  'resetar o zoom': 'reset',
  'zoom padrao': 'reset',
  'tamanho real': 'reset',
  'reset zoom': 'reset',
  'actual size': 'reset',
})

export const HISTORY_PHRASES: Readonly<Record<string, 'back' | 'forward' | 'reload' | 'undo'>> =
  Object.freeze({
    volta: 'back',
    voltar: 'back',
    'pagina anterior': 'back',
    back: 'back',
    'go back': 'back',
    avanca: 'forward',
    avancar: 'forward',
    'proxima pagina': 'forward',
    forward: 'forward',
    'go forward': 'forward',
    recarrega: 'reload',
    recarregar: 'reload',
    'recarrega a pagina': 'reload',
    atualiza: 'reload',
    atualizar: 'reload',
    'atualiza a pagina': 'reload',
    reload: 'reload',
    refresh: 'reload',
    'reload page': 'reload',
    'refresh page': 'reload',
    desfaz: 'undo',
    desfazer: 'undo',
    undo: 'undo',
  })

export const REPEAT_SCROLL_PHRASES = new Set([
  'mais um pouco',
  'rola mais um pouco',
  'continua rolando',
  'a little more',
  'scroll a little more',
  'scroll more',
])

export const PAGE_DOWN_PHRASES = new Set([
  'desce uma pagina',
  'descer uma pagina',
  'desce a pagina',
  'rola uma pagina para baixo',
  'rola uma pagina pra baixo',
  'page down',
  'scroll down a page',
  'scroll a page down',
])

export const PAGE_UP_PHRASES = new Set([
  'sobe uma pagina',
  'subir uma pagina',
  'sobe a pagina',
  'rola uma pagina para cima',
  'rola uma pagina pra cima',
  'page up',
  'scroll up a page',
  'scroll a page up',
])

export const BARE_FIND_PHRASES = new Set([
  'busca na pagina',
  'buscar na pagina',
  'achar',
  'achar na pagina',
  'procura na pagina',
  'procurar na pagina',
  'find',
  'find in page',
  'search in page',
])

export const LEADING_QUESTION_WORDS = new Set([
  'pode',
  'poderia',
  'sera',
  'como',
  'qual',
  'quais',
  'onde',
  'porque',
  'can',
  'could',
  'would',
  'should',
  'what',
  'where',
  'why',
  'how',
  'is',
  'are',
  'do',
  'does',
  'did',
])

export const BLOCKED_OUTSIDE_WORDS = new Set([
  'se',
  'quando',
  'talvez',
  'caso',
  'nao',
  'nunca',
  'exceto',
  'espera',
  'espere',
  'depois',
  'amanha',
  'antes',
  'entao',
  'mas',
  'ou',
  'e',
  'if',
  'when',
  'maybe',
  'perhaps',
  'unless',
  'after',
  'before',
  'except',
  'wait',
  "don't",
  'dont',
  'never',
  'tomorrow',
  'probably',
  'then',
  'but',
  'or',
  'and',
])

export const BLOCKED_OUTSIDE_PHRASES = [
  'por que',
  'ainda nao',
  'so depois',
  'only if',
  'do not',
] as const

export const SCROLL_DIRECTION_MAP: Readonly<Record<string, 'up' | 'down' | 'left' | 'right'>> =
  Object.freeze({
    baixo: 'down',
    desce: 'down',
    descer: 'down',
    down: 'down',
    cima: 'up',
    sobe: 'up',
    subir: 'up',
    up: 'up',
    esquerda: 'left',
    left: 'left',
    direita: 'right',
    right: 'right',
  })
