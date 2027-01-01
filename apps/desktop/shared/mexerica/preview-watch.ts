export const PREVIEW_WATCH_CHANNEL = 'mexerica:previewWatch'
export const FRAMES_RESTARTED_CHANNEL = 'mexerica:framesRestarted'

export type PreviewWatchApi = {
  /** Resolves true once the preview frame by this name stopped answering and was closed, false when it left the page. */
  mexericaPreviewStuck(frameName: string): Promise<boolean>
  /** The process the isolated frames share was closed, so each of them has to be drawn again. */
  onMexericaFramesRestarted(cb: () => void): () => void
}
