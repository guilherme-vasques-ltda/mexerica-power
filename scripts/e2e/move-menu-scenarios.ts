// Moving an open conversation between computers from the message box's menu, and what the
// notice above the box says about it.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { agentEvents } from './agent-log.ts'
import { forgetComputer } from './computer-scenarios.ts'
import { artifacts, until } from './processes.ts'
import { fixtureBundle, startSecondComputer } from './second-computer.ts'
import { newTaskOn } from './tunnel-scenarios.ts'
import { newTask, pickAgent, send } from './ui.ts'

import type { Scenario } from './ui.ts'
import type { Page } from 'playwright-core'

const LABEL = 'E2E move mini'
const HOME = 'E2E fixture agent'

export const MOVE_WAITS =
  /"path":"\/agent\/conversations\/[^"]+\/runtime","status":409,"error_code":"conversation_busy"/
const BACKEND_DIR = resolve(import.meta.dirname, '../../apps/backend')

/** Two clicks: the chip in the message box, then the computer. */
async function moveFromMenu(page: Page, to: string) {
  await page.getByRole('button', { name: /^Runs on / }).click()
  await page.getByRole('menuitem', { name: `Move to ${to}` }).click()
}

const movedTo = (page: Page, name: string) =>
  page.getByText(`The conversation now runs on ${name}`).waitFor({ timeout: 60_000 })

/** A repository with everything sent to its remote but one new file. */
function folderWithUnsentFile(home: string) {
  const remote = join(home, 'move-remote.git')
  const folder = join(home, 'move-project')
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args], {
      cwd,
      stdio: 'ignore',
    })

  mkdirSync(remote)
  git(remote, 'init', '--bare')
  mkdirSync(folder)
  git(folder, 'init')
  git(folder, 'remote', 'add', 'origin', remote)
  git(folder, 'commit', '--allow-empty', '--no-gpg-sign', '-m', 'first')
  git(folder, 'push', 'origin', 'HEAD')
  writeFileSync(join(folder, 'not-sent.txt'), 'not sent')

  return folder
}

/** Sets the project folder a conversation works in, on the computer it is on. */
function workIn(mongoUri: string, marker: string, path: string) {
  const script = `
    import { MongoClient } from 'mongodb'
    const client = await new MongoClient(process.argv[1]).connect()
    const conversations = client.db('nuphos_e2e').collection('agent_conversations')
    const row = await conversations.findOne({ firstMessage: { $regex: process.argv[2] } })
    await conversations.updateOne(
      { _id: row._id },
      { $set: { workspace: { kind: 'folder', path: process.argv[3], runtimeId: row.runtimeId } } },
    )
    await client.close()`

  execFileSync('bun', ['-e', script, mongoUri, marker, path], {
    cwd: BACKEND_DIR,
    timeout: 10_000,
  })
}

export const moveMenuScenarios: Scenario[] = [
  {
    name: 'a conversation moves to a second computer and back from the message box',
    // The move asks again until the response ends.
    expected: MOVE_WAITS,
    run: async (page, stack) => {
      const release = join(artifacts, 'move-release')
      const computer = await startSecondComputer(stack, LABEL, {
        runtimeDir: fixtureBundle(stack, 'move-mini', release),
      })

      try {
        await newTaskOn(page, LABEL)
        await newTask(page)
        await pickAgent(page, HOME)
        await send(page, 'Before the move E2E_DELIVERY:menu-start')
        await page.getByText('ACK E2E_DELIVERY:menu-start').waitFor()

        await moveFromMenu(page, LABEL)
        await movedTo(page, LABEL)

        const folder = folderWithUnsentFile(computer.home)

        workIn(stack.mongoUri, 'E2E_DELIVERY:menu-start', folder)
        await moveFromMenu(page, HOME)
        await page.getByText(`Not sent to GitHub, so they stay on ${LABEL}: 1 file.`).waitFor()
        await page.screenshot({ path: join(artifacts, 'move-unsent.png') })
        await page.getByRole('button', { name: 'Move anyway' }).click()
        await movedTo(page, HOME)
        rmSync(join(folder, 'not-sent.txt'))

        await moveFromMenu(page, LABEL)
        await movedTo(page, LABEL)
        await send(page, 'Hold the move E2E_WAIT_RELEASE E2E_DELIVERY:menu-held')
        await until('the turn to start on the second computer', async () =>
          agentEvents(stack).includes('start E2E_DELIVERY:menu-held'),
        )
        await moveFromMenu(page, HOME)
        await page.getByText(`Moves to ${HOME} when the Agent finishes`).waitFor()
        await page.screenshot({ path: join(artifacts, 'move-waiting.png') })
        writeFileSync(release, '')
        await movedTo(page, HOME)
        await page.getByText('ACK E2E_DELIVERY:menu-held').waitFor()

        await page.getByRole('button', { name: 'Undo' }).click()
        await movedTo(page, LABEL)
        await page.screenshot({ path: join(artifacts, 'move-undone.png') })
      } finally {
        await computer.stop()
        forgetComputer(stack.mongoUri, computer.deviceId)
      }
    },
  },
]
