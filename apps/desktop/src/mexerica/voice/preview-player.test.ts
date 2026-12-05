import assert from 'node:assert/strict'
import { test } from 'node:test'

import { previewPlayer } from './preview-player.ts'

type FakeAudio = {
  paused: boolean
  onended: (() => void) | null
  onerror: (() => void) | null
  play: () => Promise<void>
  pause: () => void
}

function fakeMedia(refuse = false) {
  let next = 0
  const made: string[] = []
  const revoked: string[] = []
  const players: FakeAudio[] = []
  const media = {
    url: () => {
      const url = `blob:preview-${++next}`

      made.push(url)

      return url
    },
    revoke: (url: string) => {
      revoked.push(url)
    },
    audio: () => {
      const player: FakeAudio = {
        paused: false,
        onended: null,
        onerror: null,
        play: () => (refuse ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve()),
        pause: () => {
          player.paused = true
        },
      }

      players.push(player)

      return player
    },
  }

  return { media, made, revoked, players }
}

const SOUND = new Uint8Array([82, 73, 70, 70])

test('a preview that ends or fails lets go of its URL once', async () => {
  const { media, made, revoked, players } = fakeMedia()
  const player = previewPlayer(media)

  await player.play(SOUND, 'audio/wav')
  players[0]?.onended?.()
  players[0]?.onended?.()
  await player.play(SOUND, 'audio/wav')
  players[1]?.onerror?.()
  assert.deepEqual(revoked, made)
})

test('a new preview stops the one playing and lets go of its URL', async () => {
  const { media, made, revoked, players } = fakeMedia()
  const player = previewPlayer(media)

  await player.play(SOUND, 'audio/wav')
  await player.play(SOUND, 'audio/mpeg')
  assert.equal(players[0]?.paused, true)
  assert.deepEqual(revoked, [made[0]])
  // The replaced preview's late end does not touch the one now playing.
  players[0]?.onended?.()
  assert.deepEqual(revoked, [made[0]])
})

test('a preview the system refuses to play lets go of its URL and reports the failure', async () => {
  const { media, made, revoked } = fakeMedia(true)
  const player = previewPlayer(media)

  await assert.rejects(player.play(SOUND, 'audio/wav'), /NotAllowedError/u)
  assert.deepEqual(revoked, made)
})

test('leaving the screen lets go of the preview, and a late one is never played', async () => {
  const { media, made, revoked, players } = fakeMedia()
  const player = previewPlayer(media)

  await player.play(SOUND, 'audio/wav')
  player.close()
  assert.equal(players[0]?.paused, true)
  assert.deepEqual(revoked, made)
  await player.play(SOUND, 'audio/wav')
  assert.equal(made.length, 1)
  player.close()
  assert.equal(revoked.length, 1)
})

test('stopping the preview lets go of it, and the next one still plays', async () => {
  const { media, made, revoked, players } = fakeMedia()
  const player = previewPlayer(media)

  await player.play(SOUND, 'audio/wav')
  player.stop()
  assert.equal(players[0]?.paused, true)
  assert.deepEqual(revoked, made)
  await player.play(SOUND, 'audio/wav')
  assert.equal(players.length, 2)
  assert.equal(players[1]?.paused, false)
})
