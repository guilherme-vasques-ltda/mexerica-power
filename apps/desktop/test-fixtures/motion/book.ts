import { parseProduction } from '../../src/mexerica/motion/production'

import type { Production, Project } from '../../src/mexerica/motion/production'

const help =
  'Para testar, envie “Final: A gente se vê sábado”, “Nome: Papel de Sol” ou “Horizontal”.'
const edits =
  'Confira a nova versão antes de aplicar o roteiro. A gravação continua igual. Se mudar o nome ou a data, confira também a voz.'

function applyLine(plan: Production, line: string) {
  const value = line.replace(/^formato\s*:\s*/iu, '')

  if (/^(?:horizontal|16:9)$/iu.test(value)) plan.formato = '16:9'
  else if (/^(?:vertical|9:16)$/iu.test(value)) plan.formato = '9:16'
  else {
    const change = /^(nome|marca|final|assinatura)\s*:\s*([^`]{1,50})$/iu.exec(line)

    if (!change || !plan.marca) return false
    const text = change[2].trim()

    if (!text) return false
    if (/^(?:nome|marca)$/iu.test(change[1])) plan.marca.nome = text
    else {
      const final = plan.cenas.find((s) => s.id === 'assinatura')

      if (!final) return false
      final.texto = text
    }
  }

  return true
}

export function bookConversation(project: Project) {
  let latest = project.plan
  const sound = ['voz', 'musica', 'efeito'].every((id) => project.files.has(id))
  const intro = [
    project.plan.segundos === 10
      ? 'O leitor quer mistério e gatos. A livreira tem uma indicação e o gato responde. O livro encaixa na estante e o convite aparece na batida.'
      : 'Um vão na estante. A cada indicação, chegamos mais perto de encontrar o livro que faltava. Quando ele encaixa, aparece o convite para a abertura da livraria.',
    sound
      ? 'Abra o Estúdio de vídeo e aplique o roteiro para ver o corte com voz, música e efeitos.'
      : 'O pacote Vertical.zip não carregou. Você pode testar as seis cenas sem áudio ou abrir o ZIP no Estúdio de vídeo.',
    help,
  ].join('\n\n')

  function proposal(message: string) {
    return [message, '', '```mexerica-producao', JSON.stringify(latest), '```'].join('\n')
  }

  function reply(text: string) {
    const lines = text
      .trim()
      .replace(/^\/(?:encaixe|editar|montar|producao)\b\s*/iu, '')
      .split(/\r?\n/u)
      .map((s) => s.trim())
      .filter(Boolean)

    try {
      let source: unknown = latest

      if (lines[0]?.startsWith('{')) {
        source = (JSON.parse(lines[0]) as { projeto?: unknown }).projeto
        lines.shift()
      }
      const draft = parseProduction(source)

      if (draft.estilo !== 'encaixe') return help
      for (const line of lines) if (!applyLine(draft, line)) return help
      latest = parseProduction(draft)

      if (!lines.length) return proposal(intro)

      return proposal(sound ? edits : 'Confira a nova versão antes de aplicar o roteiro.')
    } catch {
      return `Use até 42 caracteres no nome e 50 no final. ${help}`
    }
  }

  return {
    first: `A Vira Página abre sábado, às 10h. Quero convidar a vizinhança em um vídeo vertical de ${project.plan.segundos} segundos.`,
    answer: proposal(intro),
    reply,
  }
}
