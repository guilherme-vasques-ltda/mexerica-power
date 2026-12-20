// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { ProjectCommandEditor } from './ProjectCommandEditor.tsx'
import { renderUi } from './ui-test-fixtures.tsx'

import type { CommandDraft } from './contract.ts'

test('submits the executable and argument vector independently and shows the effective folder', async () => {
  let saved: CommandDraft | undefined
  const command = {
    id: 'command',
    name: 'Frontend',
    executable: 'pnpm',
    args: ['dev', '--host', '127.0.0.1'],
    cwd: 'apps/site',
    keepRunning: true,
    autoStart: false,
    createdAt: 1,
    updatedAt: 1,
  }

  await renderUi(
    <ProjectCommandEditor
      command={command}
      root="/worktree"
      onSave={(draft) => {
        saved = draft

        return Promise.resolve(true)
      }}
      onCancel={() => {}}
    />,
    async ({ body }) => {
      assert.match(body.textContent, /\/worktree\/apps\/site/)
      assert.match(body.textContent, /Automatic starts require your approval/)
      assert.equal(body.querySelector('textarea')?.value, JSON.stringify(command.args))
      await act(async () => {
        await Promise.resolve()
        body
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      assert.deepEqual(saved?.args, command.args)
      assert.equal(saved?.autoStart, false)
      assert.equal(saved?.keepRunning, true)
    },
  )
})
