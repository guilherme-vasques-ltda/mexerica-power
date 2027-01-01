// Mexerica: the backend's side of the simulated Boat (run-pi-cloud.ts), beside the simulated AI. Calls to
// the provider go to the script, which runs each machine's host; and the script can run the minute's
// sweep at once, as if later, so a computer's ten idle minutes are not waited for.
const { MEXERICA_E2E_BOAT_URL: boat = '', MEXERICA_E2E_SWEEP_PORT: port = '' } = process.env
const BOAT = 'https://boat.dev'
const BACKEND = '../../apps/backend/src/mexerica/cloud-work'
const fetched = globalThis.fetch

// In place before the backend's modules load, which the simulated AI does: the provider's client keeps
// the fetch it finds then. None of its calls may leave for the real provider.
globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(BOAT)) return fetched(input, init)
    const local = boat + url.slice(BOAT.length)

    return fetched(input instanceof Request ? new Request(local, input) : local, init)
  },
  { preconnect: fetched.preconnect },
)

await import('./mexerica-ai-stub.ts')

Bun.serve({
  hostname: '127.0.0.1',
  port: Number(port),
  idleTimeout: 60,
  async fetch(request) {
    const ahead = Number(new URL(request.url).searchParams.get('ahead')) * 60_000
    const [{ sweepCloudWork }, { cloudWorkDeps }] = await Promise.all([
      import(`${BACKEND}/sweep`),
      import(`${BACKEND}/deps`),
    ])

    await sweepCloudWork({ ...cloudWorkDeps(), now: () => new Date(Date.now() + ahead) })

    return new Response('swept')
  },
})
