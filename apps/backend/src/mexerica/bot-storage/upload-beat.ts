import { storageFiles } from './store'

/** How often a running upload says it is alive; the clean-up waits many beats before dropping it. */
export const UPLOAD_BEAT_MS = 5 * 60 * 1000

/**
 * Keeps an upload's record fresh while its writer runs, so the clean-up never drops one whose
 * bytes can still be published; only a writer that stopped beating, its process gone, goes.
 */
export function keepAlive(fileId: string, clock: () => Date, every = UPLOAD_BEAT_MS) {
  const timer = setInterval(() => {
    void storageFiles()
      .updateOne({ _id: fileId, state: 'uploading' }, { $set: { updatedAt: clock() } })
      .catch(() => {})
  }, every)

  timer.unref()

  return () => clearInterval(timer)
}
