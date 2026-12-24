// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { asksAgain } from '../again.ts'
import { parseInstantCommand } from '../instant.ts'

const FILLERS = new Set('é éé eh hum hm hmm hã ah uh uhm um er então tá so well'.split(' '))

const ASKING = ['você pode ', 'voce pode ', 'pode ', 'poderia ', 'can you ', 'could you ']

function withoutAsking(text: string): string | null {
  const start = ASKING.find((words) => text.toLowerCase().startsWith(words))
  const bare = start ? text.slice(start.length).replace(/\?$/u, '').trim() : ''
  const intent = parseInstantCommand(bare)

  // "Pode clicar em Enviar?" may be asking whether it is safe to: that one is for the conversation.
  return intent && intent.kind !== 'click_label' ? bare : null
}

/**
 * "É... rola para baixo" and "pode rolar para baixo" are "rola para baixo". Only a command loses
 * its start: in anything else those words may mean something ("é possível…", "pode ser"), so it
 * stays as it was said.
 */
export function withoutFillers(text: string): string {
  const words = text.trim().split(/\s+/)
  const first = words.findIndex(
    (word) => !FILLERS.has(word.toLowerCase().replace(/[.,…]{1,3}$/u, '')),
  )
  const bare = words.slice(Math.max(first, 0)).join(' ')

  return withoutAsking(bare) ?? (asksAgain(bare) || parseInstantCommand(bare) ? bare : text)
}
