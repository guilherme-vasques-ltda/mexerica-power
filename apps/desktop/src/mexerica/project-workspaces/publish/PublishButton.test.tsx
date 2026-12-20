// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, renderUi, status } from '../ui-test-fixtures.tsx'

import { PublishButton } from './PublishButton.tsx'
import { setPublishEnabled } from './publishPref.ts'

test('shows the button only when there are changes or commits ahead, and opens the dialog', async () => {
  await renderUi(
    <PublishButton record={record} status={{ ...status, dirty: false, ahead: 0 }} teamId="team" />,
    async ({ body }) => {
      assert.doesNotMatch(body.textContent ?? '', /Send for review/)
      assert.equal(body.querySelector('button'), null)
    },
  )
  await renderUi(
    <PublishButton
      record={record}
      status={{ ...status, dirty: true, ahead: 0 }}
      teamId="team"
      suggestedMessage="Fix login"
    />,
    async ({ body, click }) => {
      assert.match(body.textContent ?? '', /Send for review/)
      await click('Send for review')
      assert.match(body.textContent ?? '', /Save, send and open review/)
      assert.equal(body.querySelector('textarea')?.value, 'Fix login')
      assert.match(body.textContent ?? '', /Waiting/)
    },
  )
  await renderUi(
    <PublishButton record={record} status={{ ...status, dirty: false, ahead: 2 }} teamId="team" />,
    async ({ body }) => {
      assert.match(body.textContent ?? '', /Send for review/)
    },
  )
})

test('shows Send changes and the existing review link once a review is open', async () => {
  const url = 'https://github.com/acme/app/pull/1'

  await renderUi(
    <PublishButton record={{ ...record, pullUrl: url }} status={status} teamId="team" />,
    async ({ body, click }) => {
      assert.match(body.textContent ?? '', /Send changes/)
      await click('Send changes')
      const link = [...body.querySelectorAll('a')].find(
        (item) => item.textContent === 'Open review',
      )

      assert.equal(link?.getAttribute('href'), url)
    },
  )
})

test('hides the button while the worktree is busy and when the preference is off', async () => {
  await renderUi(
    <PublishButton
      record={record}
      status={{ ...status, operation: 'rebase', locked: true, missing: true }}
      teamId="team"
    />,
    async ({ body }) => {
      assert.equal(body.querySelector('button'), null)
    },
  )
  await renderUi(
    async () => {
      setPublishEnabled(false)

      return <PublishButton record={record} status={status} teamId="team" />
    },
    async ({ body }) => {
      assert.equal(body.querySelector('button'), null)
    },
  )
})
