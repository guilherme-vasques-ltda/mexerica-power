// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { ProjectCommandsPanel } from './ProjectCommandsPanel.tsx'
import { renderUi } from './ui-test-fixtures.tsx'

import type { CommandState } from './contract.ts'

test('shows live, restarting and blocked commands, and offers a manual reset', async () => {
  const touched: string[] = []
  const command = {
    executable: 'pnpm',
    args: ['dev'],
    cwd: '.',
    autoStart: false,
    keepRunning: true,
    createdAt: 0,
    updatedAt: 0,
  }
  const rows = ['running', 'restarting', 'circuit-open'].map((state, index) => ({
    ...command,
    id: String(index),
    name: `Process ${String(index)}`,
    run: { state: state as CommandState, restarts: index },
  }))

  await renderUi(
    <ProjectCommandsPanel teamId="commands" visible context={{ projectId: 'project' }} />,
    async ({ body, click }) => {
      assert.match(body.textContent, /Running/)
      assert.match(body.textContent, /Restarting/)
      const blocked = body.querySelectorAll('article')[2]

      assert.match(blocked.textContent, /3 automatic restarts in 60 seconds/)
      assert.equal(
        [...blocked.querySelectorAll('button')].find((button) => button.textContent === 'Start')
          ?.disabled,
        true,
      )
      await click('Restart manually')
      assert.ok(touched.includes('project-commands:restart'))
    },
    (channel) => {
      touched.push(channel)

      return Promise.resolve(
        channel === 'project-commands:list' ? { cwd: '/source', commands: rows } : true,
      )
    },
  )
})
