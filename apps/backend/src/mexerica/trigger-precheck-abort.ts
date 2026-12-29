// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// All precheck requests share a deadline, including name resolution and body reads.
export async function withAbortSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onAbortCleanup?: () => void,
): Promise<T> {
  if (signal.aborted) throw new Error('Precheck timed out')

  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      onAbortCleanup?.()
      reject(new Error('Precheck timed out'))
    }

    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (result) => {
        signal.removeEventListener('abort', onAbort)
        resolve(result)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(err instanceof Error ? err : new Error(String(err)))
      },
    )
  })
}
