import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  linkReviewKey,
  linkSource,
  parseSkillLinkCapabilities,
  parseSkillLinks,
} from './contract.ts'

test('links are on only when the server announces them', () => {
  assert.equal(parseSkillLinkCapabilities({ skillLinks: 1 }), true)
  assert.equal(parseSkillLinkCapabilities({}), false)
  assert.equal(parseSkillLinkCapabilities(null), false)
})

test('reads links, drops unreadable entries and treats an unknown mode as notify', () => {
  const links = parseSkillLinks({
    links: [
      {
        name: 'pdf',
        repo: 'acme/skills',
        ref: null,
        path: 'skills/pdf',
        commitSha: 'a'.repeat(40),
        fromPack: false,
        mode: 'someday',
        update: {
          latestCommit: 'b'.repeat(40),
          changes: { added: ['run.sh'], changed: ['SKILL.md'], removed: [] },
          executables: ['run.sh'],
        },
        missing: false,
        checkedAt: '2026-12-17T12:00:00.000Z',
      },
      { name: 'broken' },
    ],
  })

  assert.equal(links.length, 1)
  assert.equal(links[0]?.mode, 'notify')
  assert.deepEqual(links[0]?.update?.executables, ['run.sh'])
})

test('a link without a readable update shows none', () => {
  const [link] = parseSkillLinks({
    links: [{ name: 'pdf', repo: 'acme/skills', commitSha: 'a'.repeat(40), update: { nope: 1 } }],
  })

  assert.equal(link?.update, null)
  assert.equal(link?.ref, null)
})

test('an old server or an error reads as no links', () => {
  assert.deepEqual(parseSkillLinks(undefined), [])
  assert.deepEqual(parseSkillLinks({ links: 'x' }), [])
})

test('the link form builds owner/repo/folder#branch, and passes a pasted URL as it is', () => {
  assert.equal(linkSource('acme/skills', 'main', '/skills/pdf/'), 'acme/skills/skills/pdf#main')
  assert.equal(linkSource(' acme/skills ', '', ''), 'acme/skills')
  assert.equal(
    linkSource('https://github.com/acme/skills/tree/dev/pdf', 'ignored', ''),
    'https://github.com/acme/skills/tree/dev/pdf',
  )
})

test('a review belongs to one skill, tab and version', () => {
  const sha = 'a'.repeat(40)

  assert.notEqual(linkReviewKey('team', 'a', sha), linkReviewKey('team', 'b', sha))
  assert.notEqual(linkReviewKey('team', 'a', sha), linkReviewKey('personal', 'a', sha))
  assert.notEqual(linkReviewKey('team', 'a', sha), linkReviewKey('team', 'a', 'b'.repeat(40)))
  assert.notEqual(linkReviewKey('team', 'a|b', sha), linkReviewKey('team', 'a', `b|${sha}`))
  assert.equal(linkReviewKey('team', 'a', sha), linkReviewKey('team', 'a', sha))
})
