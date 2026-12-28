import { compactLaunch, locationReply } from '../../src/mexerica/motion/launch'
import { parseProduction } from '../../src/mexerica/motion/production'

import type { Production } from '../../src/mexerica/motion/production'

const help =
  'Nesta simulação, envie “Horizontal”, “Evento: Feira das Flores” ou “Final: Conheça o Mexerica”.'
const intro =
  'Em 24 segundos, o pedido da Dani vira um mapa nas mãos da Lume. Nina prepara o convite e Caju monta o site. A conversa é encenada.\n\nAbra o Estúdio de vídeo para alternar entre vertical e horizontal. '

function applyLine(draft: ReturnType<typeof compactLaunch>, line: string) {
  if (/^(?:horizontal|16:9)$/iu.test(line)) draft.formato = '16:9'
  else if (/^(?:vertical|9:16)$/iu.test(line)) draft.formato = '9:16'
  else {
    const split = line.indexOf(':')

    if (split <= 0) return false
    const key = line.slice(0, split).trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    const value = line.slice(split + 1).trim()
    let name = key

    if (key === 'evento') name = 'nome'
    if (key === 'final') name = 'assinatura'
    if (draft.evento && Object.hasOwn(draft.evento, name)) {
      if (name === 'local') draft.textos.resposta = locationReply(value)
      Object.assign(draft.evento, { [name]: value })
    } else if (Object.hasOwn(draft.textos, name)) draft.textos[name] = value
    else return false
  }

  return true
}

export function launchConversation(plan: Production) {
  let latest = compactLaunch(plan)

  function proposal(message: string) {
    return [message, '', '```mexerica-producao', JSON.stringify(latest), '```'].join('\n')
  }

  function reply(text: string) {
    const body = text
      .trim()
      .replace(/^\/(?:lancamento|editar|montar|producao|demo lancamento)\b\s*/iu, '')
    const lines = body
      .split(/\r?\n/u)
      .map((s) => s.trim())
      .filter(Boolean)

    try {
      let source: unknown = latest

      if (lines[0]?.startsWith('{')) {
        source = (JSON.parse(lines[0]) as { projeto?: unknown }).projeto
        lines.shift()
      }
      const base = parseProduction(source)

      if (base.estilo !== 'lancamento') return help
      const draft = compactLaunch(base)

      for (const line of lines) if (!applyLine(draft, line)) return help
      latest = compactLaunch(parseProduction(draft))

      return proposal(
        lines.length ? 'Confira a nova versão antes de aplicar o roteiro.' : intro + help,
      )
    } catch {
      return `Confira se o texto cabe na cena e tente de novo. ${help}`
    }
  }

  return {
    first: '/lancamento 9:16',
    answer: proposal(intro + help),
    reply,
  }
}
