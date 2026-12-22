import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { isMicrophoneMissing, listMicrophones, MICROPHONE_KEY } from './microphone.ts'
import { onMicrophoneGone, openMicrophoneStream, readMicrophone } from './microphone.ts'
import { saveMicrophone } from './microphone.ts'

const stored = new Map<string, string>()
const asked: MediaStreamConstraints[] = []
let blocked = false
let refuse: string | null = null
let inputs: { kind: string; deviceId: string; label: string }[] = []
let ended: (() => void)[] = []

const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, value })

define('window', globalThis)
define('localStorage', {
  getItem: (key: string) => {
    if (blocked) throw new Error('blocked')

    return stored.get(key) ?? null
  },
  setItem: (key: string, value: string) => {
    if (blocked) throw new Error('blocked')
    stored.set(key, value)
  },
})
define('navigator', {
  languages: ['en'],
  mediaDevices: {
    enumerateDevices: async () => inputs,
    getUserMedia: async (constraints: MediaStreamConstraints) => {
      asked.push(constraints)
      if (refuse) throw Object.assign(new Error('refused'), { name: refuse })

      return {
        getTracks: () => [
          { stop() {}, addEventListener: (_type: string, run: () => void) => ended.push(run) },
        ],
      }
    },
  },
})

afterEach(() => {
  stored.clear()
  asked.length = 0
  blocked = false
  refuse = null
  inputs = []
  ended = []
})

const headset = { id: 'usb-1', label: 'Headset' }

test("without a choice the system's default is asked for, as before", async () => {
  await openMicrophoneStream()
  await openMicrophoneStream({ echoCancellation: true })
  assert.deepEqual(asked, [{ audio: true }, { audio: { echoCancellation: true } }])
  refuse = 'NotFoundError'
  await assert.rejects(openMicrophoneStream(), (cause) => !isMicrophoneMissing(cause))
})

test('a chosen microphone is asked for exactly, on top of the options of a call', async () => {
  saveMicrophone(headset)
  await openMicrophoneStream()
  await openMicrophoneStream({ echoCancellation: true, noiseSuppression: true, channelCount: 1 })
  assert.deepEqual(asked, [
    { audio: { deviceId: { exact: 'usb-1' } } },
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
        deviceId: { exact: 'usb-1' },
      },
    },
  ])
})

test('a chosen microphone that is away fails and never opens another one', async () => {
  saveMicrophone(headset)
  for (const name of ['OverconstrainedError', 'NotFoundError']) {
    asked.length = 0
    refuse = name
    await assert.rejects(openMicrophoneStream(), isMicrophoneMissing)
    assert.equal(asked.length, 1)
  }
  refuse = 'NotAllowedError'
  await assert.rejects(openMicrophoneStream(), { name: 'NotAllowedError' })
})

test('losing the chosen microphone while it records is told once to whoever opened it', async () => {
  let told = 0
  let call = 0
  const off = onMicrophoneGone(() => {
    told += 1
  })

  await openMicrophoneStream()
  assert.equal(ended.length, 0)
  saveMicrophone(headset)
  await openMicrophoneStream()
  ended.pop()?.()
  await openMicrophoneStream({}, () => {
    call += 1
  })
  ended.pop()?.()
  off()
  assert.deepEqual([told, call], [1, 1])
})

test('the list leaves out the entries that repeat a microphone and says when names are hidden', async () => {
  inputs = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - Headset' },
    { kind: 'audioinput', deviceId: 'communications', label: 'Communications - Headset' },
    { kind: 'audioinput', deviceId: 'usb-1', label: 'Headset' },
    { kind: 'audiooutput', deviceId: 'out', label: 'Speaker' },
  ]
  assert.deepEqual(await listMicrophones(), { devices: [headset], hidden: false })
  inputs = []
  assert.deepEqual(await listMicrophones(), { devices: [], hidden: false })
  inputs = [{ kind: 'audioinput', deviceId: '', label: '' }]
  assert.deepEqual(await listMicrophones(), { devices: [], hidden: true })
  assert.equal(asked.length, 0)
})

test('a blocked or broken storage falls back to the default', () => {
  saveMicrophone(headset)
  assert.deepEqual(readMicrophone(), headset)
  saveMicrophone(null)
  assert.equal(readMicrophone(), null)
  for (const raw of ['{', '3', '{"id":7}', '{"id":""}']) {
    stored.set(MICROPHONE_KEY, raw)
    assert.equal(readMicrophone(), null, raw)
  }
  blocked = true
  saveMicrophone(headset)
  assert.equal(readMicrophone(), null)
})
