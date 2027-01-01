import { expect, test } from 'bun:test'

import { appLink } from '@/mexerica/app-link'
import { WEB_APP_URL } from '@/mexerica/product-urls'

import { cloudReturnTarget } from './return-target'

test('maps only named return targets to server-owned addresses', () => {
  expect(cloudReturnTarget('web', 'team-one')).toEqual({
    name: 'web',
    url: new URL('/teams/team-one/mexerica-cloud', WEB_APP_URL).toString(),
  })
  expect(cloudReturnTarget('desktop', 'team-one')).toEqual({
    name: 'desktop',
    url: appLink('open'),
  })
  expect(cloudReturnTarget('https://attacker.example', 'team-one')).toBeNull()
  expect(cloudReturnTarget('unknown', 'team-one')).toBeNull()
})
