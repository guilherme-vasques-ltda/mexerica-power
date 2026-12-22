import { expect, test } from 'bun:test'

import { choicePage } from './pages'

test("an app's own name is only ever text, in the title and in the heading", () => {
  const html = choicePage('en', {
    asker: {
      handle: 'request',
      name: '</title><script>alert(1)</script>',
      redirectUri: 'https://app.example/back',
    },
    user: { id: 'ana', email: 'ana@example.com' },
    teams: [],
  })
  const escaped = '&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;'

  expect(html).not.toContain('<script')
  expect(html.match(/<title>(?!Mexerica<)(.*?)<\/title>/u)?.[1]).toContain(escaped)
  expect(html.match(/<title>(?!Mexerica<)(.*?)<\/title>/u)?.[1]).not.toContain('<b>')
  expect(html).toContain(`<b><bdi>${escaped}</bdi></b>`)
})
