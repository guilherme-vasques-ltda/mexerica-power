import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

import { RELAY_FRAME_BYTES } from '../relay-contract.ts'

import { WORKLET } from './audio.ts'

test('the microphone keeps sending complete frames after transferring each buffer', () => {
  const frames: ArrayBuffer[] = []
  class AudioWorkletProcessor {
    port = {
      postMessage(buffer: ArrayBuffer, transfer: ArrayBuffer[]) {
        frames.push(structuredClone(buffer, { transfer }))
      },
    }
  }
  type Processor = { process: (inputs: Float32Array[][]) => boolean }

  runInNewContext(WORKLET, {
    AudioWorkletProcessor,
    registerProcessor(_name: string, ProcessorClass: new () => Processor) {
      const mic = new ProcessorClass()

      for (const sample of [0.5, -0.5, 0])
        mic.process([[new Float32Array(RELAY_FRAME_BYTES / 2).fill(sample)]])
    },
  })
  assert.equal(frames.length, 3)
  for (const frame of frames) assert.equal(frame.byteLength, RELAY_FRAME_BYTES)
  assert.deepEqual(
    frames.map((frame) => new Int16Array(frame)[0]),
    [16383, -16384, 0],
  )
})
