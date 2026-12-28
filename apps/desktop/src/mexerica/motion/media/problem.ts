// Keep a stable asset id for the editor. Decoder messages and filenames must not reach the UI.
export class MediaProblem extends RangeError {
  readonly asset: string
  readonly reason: 'short' | 'decode' | 'size'

  constructor(asset: string, reason: MediaProblem['reason'], cause?: unknown) {
    super(`Invalid Motion media: ${reason}`, { cause })
    this.asset = asset
    this.reason = reason
  }
}
