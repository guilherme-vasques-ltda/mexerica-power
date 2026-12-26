import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'
import { ProfileMenu } from './ProfileMenu.tsx'
import { previewLinks, readLinks } from './library.ts'
import type { ProfileRequest } from '../../../shared/mexerica/browser-profiles.ts'

test('the profile panel scopes maintenance and previews clean bookmarks from inert HTML', async () => {
  const requests: ProfileRequest[] = []
  const profile = { id: 'one', kind: 'work', name: 'North' } as const

  await renderUi(
    async () => {
      Object.assign(window.api, {
        browserProfile: async (request: ProfileRequest) => {
          requests.push(request)

          return {
            current: profile,
            profiles: [profile, { id: 'two', kind: 'work', name: 'South' }],
            partition: '',
            canClaim: false,
          }
        },
      })

      return (
        <ProfileMenu
          team="team"
          user="owner"
          profile={profile}
          tabId="tab"
          guestId={7}
          address="https://store.example/orders?page=2"
          view={{ current: null }}
        />
      )
    },
    async ({ body, click }) => {
      const input = readLinks(
        '<dl><dt><a href="https://store.example/a#private">North</a></dt><dt><a href="javascript:void(0)">Ignore</a></dt></dl>',
        false,
      )

      assert.deepEqual(previewLinks([], input), {
        links: [{ label: 'North', url: 'https://store.example/a' }],
        duplicates: 0,
        skipped: 1,
      })
      await click('Browser profiles')
      assert.ok(body.textContent.includes('South'))
      await click('Browser tabs')
      await click('Favorites')
      await click('Add')
      assert.ok(body.textContent.includes('store.example/orders?page=2'))
      await click('Undo')
      assert.ok(!body.textContent.includes('store.example/orders?page=2'))
      await click('Browser data')
      await click('Location')
      await click('Forget site')
      assert.deepEqual(requests.at(-2), {
        action: 'permit',
        user: 'owner',
        team: 'team',
        id: 'one',
        guest: 7,
        origin: 'https://store.example',
        permission: 'geolocation',
      })
      assert.deepEqual(requests.at(-1), {
        action: 'forget',
        user: 'owner',
        team: 'team',
        id: 'one',
        guest: 7,
        origin: 'https://store.example',
      })
    },
  )
})
