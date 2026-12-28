export type Brand = {
  nome: string
  papel: string
  tinta: string
  destaque: string
  fonte: 'serifa' | 'sem-serifa'
}
export const bookstore: Brand = {
  nome: 'Vira Página',
  papel: '#ffefd1',
  tinta: '#102f35',
  destaque: '#e43934',
  fonte: 'serifa',
}

export function readBrand(value: unknown): Brand {
  const b = value as Brand

  if (
    !b ||
    typeof b.nome !== 'string' ||
    b.nome.length > 42 ||
    /\p{Cc}/u.test(b.nome) ||
    ![b.papel, b.tinta, b.destaque].every(
      (c) => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c),
    ) ||
    (b.fonte !== 'serifa' && b.fonte !== 'sem-serifa')
  )
    throw new Error('Invalid brand')

  return {
    nome: b.nome.trim(),
    papel: b.papel,
    tinta: b.tinta,
    destaque: b.destaque,
    fonte: b.fonte,
  }
}

// A small editable score. Photos replace the illustrations, never the words.
const story = [
  ['vao', 0, 2.4, 'Abrir a estante', 'Falta um.', 'Falta um.'],
  [
    'pergunta',
    2.4,
    5.4,
    'Perguntar ao leitor',
    'Qual livro você amou?',
    'Conta pra gente um livro que você amou.',
  ],
  ['resposta', 5.4, 8.4, 'Mostrar o favorito', 'Um de mistério.', ''],
  [
    'indicacao',
    8.4,
    11.4,
    'Indicar o próximo',
    'A gente indica o próximo.',
    'A gente indica o próximo.',
  ],
  ['encaixe', 11.4, 12.6, 'Completar a estante', '', ''],
  [
    'assinatura',
    12.6,
    15,
    'Convidar para a abertura',
    'Sábado, às 10h',
    'Vira Página. Sábado, às dez.',
  ],
] as const
const dialogue = {
  vao: [0, 1.2, 'O que eu leio agora?'],
  pergunta: [1.2, 2.4, 'Do que você gosta?'],
  resposta: [2.4, 4.4, 'Mistério! E gatos!'],
  indicacao: [4.4, 5.8, 'Olha esse aqui!', 'Então, olha esse aqui!'],
  encaixe: [5.8, 6.6, 'É esse!'],
  assinatura: [6.6, 10, 'Abre sábado, às 10h', 'Livraria Vira Página. Abre sábado, às dez.'],
} as const
const photos = ['foto1', 'foto2', 'foto3']

export function fitsBook(
  seconds: number,
  scenes: readonly { id: string; midia?: string }[],
  logo?: string,
) {
  return (
    (seconds === 15 || seconds === 10) &&
    scenes.length === story.length &&
    (logo === undefined || logo === 'imagem') &&
    scenes.every(
      (s, i) =>
        s.id === story[i][0] && (!s.midia || (i >= 1 && i <= photos.length && s.midia !== 'logo')),
    )
  )
}

export function bookScript() {
  return score(15)
}

export function shortBookScript() {
  return score(10)
}

function score(seconds: 10 | 15) {
  return {
    estilo: 'encaixe',
    marca: { ...bookstore },
    formato: '9:16',
    segundos: seconds,
    objetivo: 'Vira Página',
    direcao: 'Um lugar na estante para a próxima leitura.',
    ativos: [
      { id: 'livros', tipo: 'motion', modo: 'local' },
      ...[...photos, 'logo'].map((id) => ({ id, tipo: 'imagem', modo: 'reusar' })),
      ...['voz', 'musica', 'efeito'].map((tipo) => ({ id: tipo, tipo, modo: 'reusar' })),
    ],
    cenas: story.map(([id, start, end, objetivo, copy, speech], i) => {
      const [inicio, fim, texto, fala = texto] =
        seconds === 10 ? dialogue[id] : ([start, end, copy, speech] as const)

      return {
        id,
        inicio,
        fim,
        objetivo,
        texto,
        fala,
        visual: objetivo,
        ativos: i > 0 && i < 4 ? ['livros', photos[i - 1]] : ['livros'],
      }
    }),
    faixas: ['voz', 'musica', 'efeito'].map((id) => ({
      id,
      inicio: 0,
      duracao: seconds,
      ganho: 1,
    })),
  }
}
