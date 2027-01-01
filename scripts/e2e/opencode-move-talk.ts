// Mexerica: whether a conversation came whole to OpenCode 2, for opencode-move-installed.ts.
import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'

import type { Agent } from './run-pi-common.ts'

type Request = { messages: { role: string; content?: unknown }[] }

const times = (text: string, part: string) => text.split(part).length - 1

/** Every message of `marks` once and in order, for the model and for the person. */
export async function keptWhole(chat: Agent, marks: string[], requests: Request[]) {
  const last = requests.findLast((r) => JSON.stringify(r.messages).includes(marks.at(-1)!))!
  const said = last.messages
    .filter((m) => m.role === 'user')
    .map((m) => JSON.stringify(m.content))
    .join('\n')
  const places = marks.map((marker) => said.indexOf(marker))
  const messages = await chat.messages()
  const shown = (await chat.texts()).join('\n')

  for (const marker of marks) {
    const answer = `DONE-${marker}`
    const once = times(steps(marker, [{ text: answer }]), marker)
    const heard = times(said, marker)
    const mine = messages.filter(
      (m) => m.role === 'user' && JSON.stringify(m.parts).includes(marker),
    )

    must(heard === once, `${marker} once, got ${String(heard)}`)
    must(mine.length === 1, `${marker} sent once, got ${String(mine.length)}`)
    must(times(shown, answer) === 1, `${marker} answered once, got ${String(times(shown, answer))}`)
  }
  must(
    places.every((place, i) => i === 0 || place > places[i - 1]!),
    'the order to be kept',
  )
}
