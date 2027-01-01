import assert from 'node:assert/strict'
import { test } from 'bun:test'

import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

const actions = async (narrow: boolean) => {
  Object.assign(window.api, {
    browserExtensions: async () => [],
    onBrowserExtensionsChanged: () => () => {},
  })
  const { PageActions } = await import('./PageActions.tsx')

  return (
    <PageActions
      narrow={narrow}
      tabId="tab"
      guestId={null}
      url="https://example.com"
      active
      ready
      canGoForward={false}
      buttonClass=""
      viewRef={{ current: null }}
    />
  )
}

test('a narrow browser toolbar moves the less used actions into its menu', async () => {
  await renderUi(
    () => actions(true),
    async ({ body, click }) => {
      assert.equal(body.querySelector('[aria-label="Open in external browser"]'), null)
      await click('More actions')
      for (const item of ['Forward', 'Mute tab', 'Open in external browser'])
        assert.ok(body.textContent.includes(item), item)
    },
  )
})

test('a wide browser toolbar keeps them as buttons', async () => {
  await renderUi(
    () => actions(false),
    async ({ body }) => {
      assert.ok(body.querySelector('[aria-label="Open in external browser"]'))
      assert.equal(body.querySelector('[aria-label="More actions"]'), null)
    },
  )
})
