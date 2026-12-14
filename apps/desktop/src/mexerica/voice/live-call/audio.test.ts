import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RELAY_FRAME_BYTES } from '../relay-contract.ts'

import { CALL_MICROPHONE, WORKLET } from './audio.ts'

test('the microphone keeps sending complete frames after transferring each buffer', async () => {
  const frames: ArrayBuffer[] = []
  const module = `
    class AudioWorkletProcessor {}
    export let mic
    function registerProcessor(name, Processor) { mic = new Processor() }
    ${WORKLET}
  `
  const { mic } = (await import(`data:text/javascript,${encodeURIComponent(module)}`)) as {
    mic: {
      port: { postMessage: (buffer: ArrayBuffer, transfer: ArrayBuffer[]) => void }
      process: (inputs: Float32Array[][]) => boolean
    }
  }

  mic.port = {
    postMessage(buffer: ArrayBuffer, transfer: ArrayBuffer[]) {
      frames.push(structuredClone(buffer, { transfer }))
    },
  }
  for (const sample of [0.5, -0.5, 0])
    mic.process([[new Float32Array(RELAY_FRAME_BYTES / 2).fill(sample)]])
  assert.equal(frames.length, 3)
  for (const frame of frames) assert.equal(frame.byteLength, RELAY_FRAME_BYTES)
  assert.deepEqual(
    frames.map((frame) => new Int16Array(frame)[0]),
    [16383, -16384, 0],
  )
})

test("a call's microphone has echo cancellation on, so the Bot's voice is not heard as a request", () => {
  assert.equal(CALL_MICROPHONE.echoCancellation, true)
  assert.equal(CALL_MICROPHONE.channelCount, 1)
})
