// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #4261: after a move to an agent whose model discovery failed, the picker was empty and retry did not ask the computer again.
// A dedicated computer runs the fixture as Codex, with discovery failing until let through.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { agentLog } from './agent-log.ts'
import { aiListOpener } from './ai-list.ts'
import { forgetComputer } from './computer-scenarios.ts'
import { artifacts, until } from './processes.ts'
import { fixtureBundle, signedInAgent, startSecondComputer } from './second-computer.ts'
import { newTask, pickInRow, send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const LABEL = 'E2E Codex mini'
const PROBE_FAILS = join(artifacts, 'model-recovery-probe-fails')

const chip = (page: Page) => page.getByRole('button', { name: /^Model settings/ })
/** How often that computer has tried to read its agent's models. */
const reads = (stack: Stack) => agentLog(stack).filter(({ event }) => event === 'discovery').length

export const modelRecoveryScenarios: Scenario[] = [
  {
    name: 'a Task moved to a computer whose model read failed lists its models when the picker asks again',
    run: async (page, stack) => {
      writeFileSync(PROBE_FAILS, '')

      // The computer joins while the runtime menu is open and the pointer rests on the fixture
      // agent's row, so its row slides another row under the pointer and opens that row's
      // submenu. The pick must still reach the fixture agent (#5902).
      await newTask(page)
      await page.getByRole('button', { name: /^AI:/ }).click()
      const row = (label: string) =>
        page.getByRole('menu').getByRole('menuitem').filter({ hasText: label }).first()

      await row('E2E fixture agent').hover()
      const computer = await startSecondComputer(stack, LABEL, {
        runtimeDir: fixtureBundle(
          stack,
          'model-recovery',
          join(artifacts, 'model-recovery-release'),
          { provider: 'codex', env: { E2E_MODEL_PROBE_FAILS: PROBE_FAILS } },
        ),
        ...signedInAgent('', 'codex'),
      })

      try {
        await row(LABEL).waitFor({ timeout: 60_000 })
        await pickInRow(page, 'E2E fixture agent', /^Claude Code/)
        await send(page, 'Before the move E2E_DELIVERY:model-recovery')
        await page.getByText('ACK E2E_DELIVERY:model-recovery').waitFor({ timeout: 60_000 })
        // The move a person makes: the computer's row in the runtime menu, then its Codex.
        await (await aiListOpener(page)).click()
        await pickInRow(page, LABEL, /^Codex\b/)
        await page.getByText('moved this job from Claude Code · E2E fixture agent to').waitFor({
          timeout: 60_000,
        })

        // Its models could not be read, and the picker says so rather than offering nothing
        // or promising a list in a moment.
        await chip(page).click()
        await page
          .getByText('Couldn’t load this AI’s models', { exact: false })
          .waitFor({ timeout: 60_000 })
        await page.screenshot({ path: `${artifacts}/model-recovery-1-failed.png` })
        await page.keyboard.press('Escape')

        // Its CLI can list them again: the computer's own retry brings the list and the open
        // picker shows it. The picker's own ask is an IPC to the computer Desktop runs on, so
        // a second computer is not in that path; agent-models.test.ts covers it.
        rmSync(PROBE_FAILS, { force: true })
        const before = reads(stack)

        await until(
          'the computer to read its models again',
          async () => reads(stack) > before,
          240_000,
        )
        await chip(page).click()
        await page.getByRole('option', { name: /^fixture-small/ }).waitFor({ timeout: 60_000 })
        await page.screenshot({ path: `${artifacts}/model-recovery-2-listed.png` })
        await page.keyboard.press('Escape')
      } finally {
        rmSync(PROBE_FAILS, { force: true })
        await computer.stop()
        // Gone again, so the runtime lists later scenarios open are as long as before this one.
        forgetComputer(stack.mongoUri, computer.deviceId)
      }
    },
  },
]
