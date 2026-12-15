// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { CommandOutput } from './CommandOutput.tsx'
import { renderUi } from './ui-test-fixtures.tsx'

test('replays output as text, clears the view, and requests replay after re-opening', async () => {
  const cursors: number[] = []
  const renderOutput = () => (
    <CommandOutput teamId="output" context={{ projectId: 'fixture' }} id="command" />
  )

  await renderUi(
    renderOutput(),
    async ({ body, click, render }) => {
      assert.equal(body.querySelector('pre')?.textContent, '<script>literal</script>')
      assert.equal(body.querySelector('pre script'), null)
      await click('Clear output')
      assert.equal(body.querySelector('pre')?.textContent, '')
      await render(null)
      await render(renderOutput())
      assert.equal(body.querySelector('pre')?.textContent, '<script>literal</script>')
      assert.deepEqual(cursors, [0, 0])
    },
    (_, _team, input) => {
      const { cursor } = input as { cursor: number }

      cursors.push(cursor)

      return Promise.resolve([{ cursor: 1, stream: 'stderr', text: '<script>literal</script>' }])
    },
  )
})
