/** The part of the window a video's picture fills, in CSS pixels. */
export type FrameArea = { x: number; y: number; width: number; height: number }

export type VideoFrameWindowApi = {
  /** A PNG of that part of this window, for a video whose pixels the page may not read. */
  mexericaCaptureVideoFrame(area: FrameArea): Promise<Uint8Array<ArrayBuffer>>
}
