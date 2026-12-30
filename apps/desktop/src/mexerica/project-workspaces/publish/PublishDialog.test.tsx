// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { record, renderUi } from '../ui-test-fixtures.tsx'

import { PublishDialog } from './PublishDialog.tsx'

const PREVIEW = {
  selection: { scope: 'staged', token: 'preview-token' },
  savedCount: 2,
  draftCount: 1,
  fileCount: 1,
  files: ['feature.txt'],
  head: 'before-save',
  target: 'acme/app',
}
const previewChannel = 'project-workspaces:publish-preview'

async function flush() {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
  })
}

test('checking selected files is read-only and states exactly what will be saved', async () => {
  const calls: unknown[] = []

  await renderUi(
    <PublishDialog record={record} teamId="team" onClose={() => {}} />,
    async ({ body, click }) => {
      await flush()
      assert.match(body.textContent ?? '', /Commits already saved: 1/)
      assert.match(body.textContent ?? '', /Files to save: 2/)
      assert.match(body.textContent ?? '', /Files with drafts that stay here: 1/)
      assert.match(body.textContent ?? '', /catalogue\.txt/)
      assert.match(body.textContent ?? '', /Only the versions selected in Git will be saved/)
      assert.match(body.textContent ?? '', /acme\/app/)
      await click('Close')
      assert.deepEqual(calls, [[previewChannel, { id: record.id }]])
    },
    (name, _team, input) => {
      calls.push([name, input])

      return Promise.resolve({
        ...PREVIEW,
        savedCount: 1,
        fileCount: 2,
        files: ['catalogue.txt', 'cover.txt'],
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
    () => Promise.resolve(PREVIEW),
  )
})

test('a copy with no confirmed destination cannot start the send steps', async () => {
  const calls: string[] = []

  await renderUi(
    <PublishDialog
      record={record}
      teamId="team"
      suggestedMessage="Review updates"
      onClose={() => {}}
    />,
    async ({ body }) => {
      await flush()
      assert.match(body.textContent ?? '', /This folder is not connected to a GitHub repository/)
      assert.doesNotMatch(body.textContent ?? '', /Save and send/)
      assert.match(body.textContent ?? '', /Check again/)
      assert.deepEqual(calls, [previewChannel])
    },
    (channel) => {
      calls.push(channel)

      return Promise.resolve({ ...PREVIEW, target: undefined })
    },
  )
})

test('runs the three steps, reports progress and opens the review link', async () => {
  const seen: string[] = []
  const request = (channel: string, _team: string, input: unknown) => {
    if (channel === previewChannel) return Promise.resolve(PREVIEW)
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
    if (channel === previewChannel) return Promise.resolve(PREVIEW)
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
    (channel) => (channel === previewChannel ? Promise.resolve(PREVIEW) : Promise.reject(secret)),
  )

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Fix login" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.match(
        body.textContent ?? '',
        /Sending stopped. Check saved versions of \.env, deploy\/id_rsa/,
      )
      assert.doesNotMatch(body.textContent ?? '', /not saved|gitignore/)
    },
    (channel, _team, input) => {
      if (channel === previewChannel) return Promise.resolve(PREVIEW)
      if ((input as { step: string }).step === 'commit') return Promise.resolve({ sha: 'saved' })

      return Promise.reject(secret)
    },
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
    (channel) =>
      channel === previewChannel
        ? Promise.resolve(PREVIEW)
        : Promise.reject(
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
    (channel) =>
      channel === previewChannel
        ? Promise.resolve(PREVIEW)
        : Promise.reject(
            new Error(
              '__ATLAS_API_ERROR__' + JSON.stringify({ message: 'unsafe', code: 'unsafe-config' }),
            ),
          ),
  )
})

test('requires an explicit choice before saving everything and refreshes a stale preview', async () => {
  const changes = { ...PREVIEW, savedCount: 0, selection: { scope: 'all', token: 'all-token' } }
  const sent: unknown[] = []
  const request = (channel: string, _team: string, input: unknown) => {
    if (channel === previewChannel) return Promise.resolve(changes)
    sent.push(input)

    return Promise.reject(
      new Error(
        '__ATLAS_API_ERROR__' + JSON.stringify({ code: 'selection-changed', message: 'changed' }),
      ),
    )
  }

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Summary" onClose={() => {}} />,
    async ({ body, click }) => {
      const start = [...body.querySelectorAll('button')].find(
        (button) => button.textContent === 'Save and send',
      ) as HTMLButtonElement

      assert.equal(start.disabled, true)
      assert.match(body.textContent ?? '', /No changes are selected/)
      const checkbox = body.querySelector('input[type="checkbox"]') as HTMLInputElement

      await act(async () => checkbox.click())
      await click('Save and send')
      assert.deepEqual(sent, [
        { id: record.id, step: 'commit', message: 'Summary', selection: changes.selection },
      ])
      await click('Check again')
      assert.equal(body.querySelector('[role="checkbox"]')?.getAttribute('aria-checked'), 'false')
    },
    request,
  )
})

test('retries sending and opening a review without repeating earlier steps', async () => {
  const seen: { step: string; expectedHead?: string }[] = []
  const request = (channel: string, _team: string, input: unknown) => {
    if (channel === previewChannel) return Promise.resolve(PREVIEW)
    const step = input as (typeof seen)[number]

    seen.push(step)
    if (step.step === 'commit') return Promise.resolve({ sha: 'saved-version' })
    if (step.step === 'push' && seen.length === 2)
      return Promise.reject(new Error('simulated push failure'))
    if (step.step === 'review' && seen.length === 4)
      return Promise.reject(new Error('simulated review failure'))

    return Promise.resolve({})
  }

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Summary" onClose={() => {}} />,
    async ({ click }) => {
      await click('Save and send')
      await flush()
      await click('Send changes')
      await flush()
      await click('Send changes')
      await flush()
      assert.deepEqual(
        seen.map(({ step, expectedHead }) => [step, expectedHead]),
        [
          ['commit', undefined],
          ['push', 'saved-version'],
          ['push', 'saved-version'],
          ['review', 'saved-version'],
          ['review', 'saved-version'],
        ],
      )
    },
    request,
  )
})

test('explains an outside selection and asks for a fresh preview without sending', async () => {
  const requested: string[] = []
  const request = (channel: string, _team: string, input: unknown) => {
    if (channel === previewChannel) return Promise.resolve(PREVIEW)
    requested.push((input as { step: string }).step)

    return Promise.reject(
      new Error(
        '__ATLAS_API_ERROR__' +
          JSON.stringify({
            message: 'Git selection includes files outside this folder',
            code: 'selection-outside-folder',
          }),
      ),
    )
  }

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Summary" onClose={() => {}} />,
    async ({ body, click }) => {
      await click('Save and send')
      await flush()
      assert.match(
        body.textContent ?? '',
        /Remove files outside this folder from your Git selection/,
      )
      assert.deepEqual(requested, ['commit'])
      const warning = body.querySelector('[role="alert"]')

      assert.equal(warning?.closest('.overflow-auto'), null)
      assert.equal(body.ownerDocument.activeElement?.textContent, 'Check again')
      assert.equal(
        [...body.querySelectorAll('button')].some(
          (button) => button.textContent === 'Save and send',
        ),
        false,
      )
      await click('Check again')
      assert.doesNotMatch(body.textContent ?? '', /Remove files outside this folder/)
    },
    request,
  )
})

test('shows the outside selection before saving when the preview rejects it', async () => {
  const requested: string[] = []
  const request = (channel: string) => {
    requested.push(channel)

    return Promise.reject(
      new Error(
        '__ATLAS_API_ERROR__' +
          JSON.stringify({
            message: 'Git selection includes files outside this folder',
            code: 'selection-outside-folder',
          }),
      ),
    )
  }

  await renderUi(
    <PublishDialog record={record} teamId="team" suggestedMessage="Summary" onClose={() => {}} />,
    async ({ body }) => {
      const warning = body.querySelector('[role="alert"]')

      assert.match(warning?.textContent ?? '', /Remove files outside this folder/)
      assert.equal(warning?.closest('.overflow-auto'), null)
      assert.equal(body.ownerDocument.activeElement?.textContent, 'Check again')
      assert.deepEqual(requested, [previewChannel])
    },
    request,
  )
})
