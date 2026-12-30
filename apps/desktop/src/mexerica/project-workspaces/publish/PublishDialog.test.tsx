// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi } from '../ui-test-fixtures.tsx'

import { PublishDialog } from './PublishDialog.tsx'

async function flush() {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
  })
}

test('checking selected files is read-only and makes the current send behavior explicit', async () => {
  const calls: unknown[] = []

  await renderUi(
    <PublishDialog record={record} teamId="team" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Review changes')
      await flush()
      assert.match(body.textContent ?? '', /Saved versions1/)
      assert.match(body.textContent ?? '', /Files selected in Git2/)
      assert.match(body.textContent ?? '', /Local edits outside the selection1/)
      assert.match(body.textContent ?? '', /catalogue\.txt/)
      assert.match(body.textContent ?? '', /Save and send still includes all current changes/)
      await click('Close')
      assert.deepEqual(calls, [['project-workspaces:publish-overview', { id: record.id }]])
    },
    (name, _team, input) => {
      calls.push([name, input])

      return Promise.resolve({
        savedCount: 1,
        selectedCount: 2,
        selectedFiles: ['catalogue.txt', 'cover.txt'],
        draftCount: 1,
      })
    },
  )
})

test('requires a summary and shows all steps as waiting', async () => {
  await renderUi(
    <PublishDialog record={record} teamId="team" onClose={() => {}} />,
    async ({ body }) => {
      const start = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Save and send',
      ) as HTMLButtonElement

      assert.equal(start.disabled, true)
      assert.match(body.textContent ?? '', /Summary of the changes/)
      assert.equal((body.textContent ?? '').match(/Waiting/g)?.length, 3)
    },
  )
})

test('runs the three steps, reports progress and opens the review link', async () => {
  const seen: string[] = []
  const request = (channel: string, _team: string, input: unknown) => {
    seen.push(channel)
    if (channel !== 'project-workspaces:publish') return Promise.resolve(false)
    const step = (input as { step: string }).step

    if (step === 'commit') return Promise.resolve({ sha: 'abc' })
    if (step === 'push') return Promise.resolve({})

    return Promise.resolve({ pullUrl: 'https://github.com/acme/app/pull/3', pullNumber: 3 })
  }
  let refreshed = 0

  await renderUi(
    <PublishDialog
      record={record}
      teamId="team"
      suggestedMessage="Fix login"
      onClose={() => {}}
      onDone={() => {
        refreshed++

        return Promise.resolve()
      }}
    />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.deepEqual(seen, [
        'project-workspaces:publish',
        'project-workspaces:publish',
        'project-workspaces:publish',
      ])
      assert.equal((body.textContent ?? '').match(/Done/g)?.length, 3)
      assert.equal(refreshed, 3)
      assert.ok(
        [...body.querySelectorAll('button')].some((button) => button.textContent === 'Open review'),
      )
      assert.equal(
        [...body.querySelectorAll('button')].some(
          (button) => button.textContent === 'Save and send',
        ),
        false,
      )
    },
    request,
  )
})

test('shows the active step and cancelling stops it while keeping the message', async () => {
  const seen: { channel: string; input: unknown }[] = []
  let rejectCommit: ((error: Error) => void) | undefined
  const request = (channel: string, _team: string, input: unknown) => {
    seen.push({ channel, input })
    if (channel === 'project-workspaces:publish')
      return new Promise((_resolve, reject) => {
        rejectCommit = reject
      })
    if (channel === 'project-workspaces:publish-cancel') {
      rejectCommit?.(
        new Error(
          '__ATLAS_API_ERROR__' + JSON.stringify({ message: 'Cancelled', code: 'cancelled' }),
        ),
      )

      return Promise.resolve(true)
    }

    return Promise.resolve(false)
  }

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Fix login" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      assert.match(body.textContent ?? '', /In progress/)
      assert.match(body.textContent ?? '', /Cancel/)
      await click('Cancel')
      await flush()
      assert.deepEqual(
        seen.map((item) => item.channel),
        ['project-workspaces:publish', 'project-workspaces:publish-cancel'],
      )
      assert.match(
        body.textContent ?? '',
        /Stopped at Saving\. What was already saved stays on this computer\./,
      )
      assert.match(body.textContent ?? '', /Stopped/)
      assert.doesNotMatch(body.textContent ?? '', /In progress/)
      assert.ok(
        [...body.querySelectorAll('button')].some(
          (button) => button.textContent === 'Save and send',
        ),
      )
    },
    request,
  )
})

test('translates blocked files and authentication errors by kind', async () => {
  const secret = new Error(
    '__ATLAS_API_ERROR__' +
      JSON.stringify({
        message: 'Some files look like secrets',
        code: 'secret-files',
        details: { files: ['.env', 'deploy/id_rsa'] },
      }),
  )

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Fix login" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.match(
        body.textContent ?? '',
        /Some files look like secrets and were not saved: \.env, deploy\/id_rsa\. Add them to \.gitignore and try again\./,
      )
      assert.match(body.textContent ?? '', /Stopped/)
    },
    () => Promise.reject(secret),
  )

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Fix login" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.match(
        body.textContent ?? '',
        /Your GitHub account can't send to this repository\. Check the connection in GitHub settings\./,
      )
    },
    () =>
      Promise.reject(
        new Error('__ATLAS_API_ERROR__' + JSON.stringify({ message: 'denied', code: 'auth' })),
      ),
  )

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Fix login" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.match(
        body.textContent ?? '',
        /This repository has Git settings that could send your access elsewhere\. Remove them and try again\./,
      )
    },
    () =>
      Promise.reject(
        new Error(
          '__ATLAS_API_ERROR__' + JSON.stringify({ message: 'unsafe', code: 'unsafe-config' }),
        ),
      ),
  )
})
