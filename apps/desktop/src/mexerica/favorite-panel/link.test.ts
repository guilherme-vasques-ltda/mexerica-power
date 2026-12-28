import assert from 'node:assert/strict'
import test from 'node:test'

import { navigationFromAppPath } from '../../lib/appRoutes.ts'
import { favoriteSessionId } from '../../lib/sidebarPinnedChats.ts'

import {
  favoriteHrefForms,
  panelConversationPath,
  panelFavoriteHref,
  readPanelFavorite,
} from './link.ts'

const TEAM = '0123456789abcdef01234567'
const CHAT = '11111111-2222-4333-8444-555555555555'
const PLAIN = `/teams/${TEAM}/artifacts/report`
const STARRED = `${PLAIN}?chat=${CHAT}`

test('a starred panel keeps its chat, relative and without a version', () => {
  assert.equal(panelFavoriteHref(TEAM, 'report', CHAT), STARRED)
  assert.deepEqual(readPanelFavorite(STARRED), {
    teamId: TEAM,
    artifactId: 'report',
    sessionId: CHAT,
  })
})

test('the same panel id in two chats is two addresses', () => {
  assert.notEqual(
    panelFavoriteHref(TEAM, 'report', 'chat-a'),
    panelFavoriteHref(TEAM, 'report', 'chat-b'),
  )
})

test('no address without a chat the server can find in it, or for a file preview', () => {
  for (const chat of [null, undefined, '', 'a b', 'a&chat=b', 'a%2Fb', 'x'.repeat(129)])
    assert.equal(panelFavoriteHref(TEAM, 'report', chat), null)
  assert.equal(panelFavoriteHref(TEAM, '~file-group-1', CHAT), null)
  assert.equal(readPanelFavorite(`/teams/${TEAM}/artifacts/~file-group-1?chat=${CHAT}`), null)
})

test('a favorite saved before has no chat, and other pages are not panels', () => {
  assert.equal(readPanelFavorite(PLAIN)?.sessionId, null)
  assert.equal(readPanelFavorite(`${PLAIN}?chat=a%20b`)?.sessionId, null)
  for (const href of [`/teams/${TEAM}/dashboards`, `/teams/${TEAM}/agent/${CHAT}`, '/nope'])
    assert.equal(readPanelFavorite(href), null)
})

test('a starred panel also answers for the favorite saved without its chat', () => {
  assert.deepEqual(favoriteHrefForms(STARRED), [STARRED, PLAIN])
  assert.deepEqual(favoriteHrefForms(PLAIN), [PLAIN])
  assert.deepEqual(favoriteHrefForms(`/teams/${TEAM}/dashboards`), [`/teams/${TEAM}/dashboards`])
})

test('Desktop does not read a starred panel as a pinned Bot or chat', () => {
  assert.equal(favoriteSessionId({ href: STARRED }), null)
  assert.equal(favoriteSessionId({ key: `fav-href:${STARRED}` }), null)
})

test('a Desktop without this change still reads the address as the artifact page', () => {
  const navigation = navigationFromAppPath(STARRED)

  assert.equal(navigation?.active, 'team.artifact')
  assert.equal(navigation?.filter, 'report')
})

test('it opens through the conversation link, asking for the latest version', () => {
  const path = panelConversationPath(TEAM, CHAT, 'report')

  assert.equal(path, `/teams/${TEAM}/agent/${CHAT}?artifact=report`)
  assert.deepEqual(navigationFromAppPath(path)?.agentArtifact, { artifactId: 'report' })
})
