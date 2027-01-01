import { fixedTemplate } from './launch.ts'
import { parseProduction } from './production.ts'

/**
 * The parts of a request `productionRequest` wrote for a general project, so the chat can fold it.
 * What the person added below it stays apart; anything else is left as written.
 */
export function productionDraft(text: string) {
  if (text.length > 64000 || !text.includes('"preview-only"')) return
  const [header, ...rest] = text.split('\n')
  const match = /^\/(editar|producao|voz|trilha|efeito|filmar) (\{.+\})\s*$/u.exec(header)

  if (!match) return
  try {
    const { mode, cena, projeto } = JSON.parse(match[2])

    if (mode !== 'preview-only' || fixedTemplate(projeto?.estilo)) return
    const plan = parseProduction(projeto)

    if (!plan.cenas.some((scene) => scene.id === cena)) return

    return {
      header,
      command: match[1],
      scene: String(cena),
      description: rest.join('\n').trim(),
      plan,
    }
  } catch {
    return
  }
}
