// The part of sherpa-onnx-node (Apache-2.0) the worker uses; the package ships no declarations.
declare module 'sherpa-onnx-node' {
  type Stream = { acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void }

  export class OfflineRecognizer {
    constructor(config: {
      featConfig: { sampleRate: number; featureDim: number }
      modelConfig: {
        transducer: { encoder: string; decoder: string; joiner: string }
        tokens: string
        modelType: 'nemo_transducer'
        numThreads: number
        provider: 'cpu'
      }
    })
    createStream(): Stream
    decode(stream: Stream): void
    getResult(stream: Stream): { text: string }
  }

  export class Vad {
    constructor(
      config: {
        sileroVad: {
          model: string
          minSpeechDuration: number
          maxSpeechDuration: number
          windowSize: number
        }
        sampleRate: number
        numThreads: number
        provider: 'cpu'
      },
      bufferSeconds: number,
    )
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    front(external: boolean): { samples: Float32Array; start: number }
    pop(): void
    flush(): void
  }
}
