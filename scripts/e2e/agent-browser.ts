// An agent's browser tab in Mexerica Desktop, driven as a real agent does: its profile is isolated,
// so the person allows each site and each action in the app's own dialogs.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { appDeviceId } from './backend-log.ts'
import { artifacts, until } from './processes.ts'
import { send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

const SITE = 'Allow this Agent to use this profile on this site for 15 minutes?'

type Answer = { heading: string; detail: string; button: string }

export const forSite = (url: string, button: 'Read only' | 'Ask before acting'): Answer => ({
  heading: SITE,
  detail: new URL(url).origin,
  button,
})

export const forClick = (detail: string, button: 'Allow once' | 'Cancel'): Answer => ({
  heading: 'Allow once',
  detail,
  button,
})

/** Answers one of the dialogs the browser profile shows, a window of its own in the app. */
export async function answerBrowserDialog(page: Page, { heading, detail, button }: Answer) {
  await until(`the browser dialog "${heading}"`, async () => {
    const windows =
      page
        .context()
        .browser()
        ?.contexts()
        .flatMap((context) => context.pages()) ?? []

    for (const candidate of windows)
      if (
        candidate.url().startsWith('data:text/html') &&
        (await candidate.getByRole('heading', { name: heading, exact: true }).isVisible())
      ) {
        await candidate.getByText(detail).first().waitFor()
        await candidate.getByRole('button', { name: button, exact: true }).click()

        return true
      }
  })
}

/** One turn per call of this Task's agent, with the person's answer to the dialog it raises.
 * `{ tab, name }` alone clicks the button or link with that name. */
export function agentBrowser(page: Page, stack: Stack, name: string) {
  const answers: string[] = []
  let step = 0

  return async (args: Record<string, unknown>, dialog?: Answer) => {
    const marker = `${name}-${String(++step)}`
    const before = agentLog(stack).length

    await send(
      page,
      `Browse E2E_CALL ${'name' in args ? 'press' : 'local_browser'} ${JSON.stringify({ label: 'Use the site', device: appDeviceId(stack), ...args })} E2E_DELIVERY:${marker}`,
    )
    if (dialog) await answerBrowserDialog(page, dialog)
    await page.getByText(`ACK E2E_DELIVERY:${marker}`).waitFor()
    const call = agentLog(stack)
      .slice(before)
      .find((entry) => entry.event === 'called')
    const answer = JSON.stringify(call?.result)

    answers.push(`${JSON.stringify(args)}\n-> ${answer}`)
    writeFileSync(join(artifacts, `${name}.txt`), answers.join('\n\n'))

    return { session: call?.sessionId ?? '', answer, refused: answer.includes('"isError":true') }
  }
}

export function tabOf({ answer }: { answer: string }): number {
  const tab = Number(/tab\W+(\d+)/.exec(answer)?.[1])

  if (!tab) throw new Error(`open answered without a tab: ${answer}`)

  return tab
}
