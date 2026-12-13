// instabox deletes a machine only when its DELETE names the machine again in X-Confirm-Delete;
// without it the API answers 409 and deletes nothing. The pinned SDK predates the header, so
// the delete's fetch adds it.

/** `fetchImpl`, adding X-Confirm-Delete to the DELETE of machine `sandboxId` and to nothing else. */
export function confirmMachineDelete(fetchImpl: typeof fetch, sandboxId: string): typeof fetch {
  const machine = `/v1/machines/${encodeURIComponent(sandboxId)}`

  return Object.assign(
    async (...[input, init]: Parameters<typeof fetch>) => {
      const url = new URL(input instanceof Request ? input.url : String(input))

      if (init?.method !== 'DELETE' || url.pathname !== machine) return fetchImpl(input, init)
      const headers = new Headers(init.headers)

      headers.set('X-Confirm-Delete', sandboxId)

      return fetchImpl(input, { ...init, headers })
    },
    { preconnect: fetch.preconnect },
  )
}
