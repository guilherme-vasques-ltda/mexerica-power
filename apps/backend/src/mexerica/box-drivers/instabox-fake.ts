// A stand-in for instabox's API, passed to the SDK as its fetch: machines and snapshots in maps,
// and every mutating request it got, so a test sees what reached instabox. Nothing leaves the test.
import type { ConnectionOptions } from '@insforge/instabox-sdk'

type FakeSnapshot = { id: string; name: string; sourceMachineId: string }

export function fakeInstabox(
  machines: Record<string, string>,
  snapshots: FakeSnapshot[] = [],
  vcpus: Record<string, number> = {},
) {
  const sent: string[] = []
  const held = [...snapshots]
  const machine = (id: string) => ({
    id,
    name: id,
    state: machines[id],
    storage: { synced: true },
    ...(vcpus[id] === undefined ? {} : { spec: { vcpus: vcpus[id], memMiB: vcpus[id] * 2048 } }),
    createdAt: '2026-12-20T00:00:00Z',
  })
  const snapshot = (s: FakeSnapshot) => ({ ...s, createdAt: '2026-12-20T00:00:00Z' })
  const missing = () =>
    Response.json({ error: { code: 'not_found', message: 'no' } }, { status: 404 })
  const fetch = Object.assign(
    async (...[input, init]: Parameters<typeof globalThis.fetch>) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input)
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      const [, , kind, id, rest] = pathname.split('/')

      if (method !== 'GET') sent.push(`${method} ${pathname} ${body}`.trim())
      if (kind === 'snapshots' && !id) return Response.json({ snapshots: held.map(snapshot) })
      if (kind === 'snapshots') {
        const found = held.find((s) => s.id === id)

        if (!found) return missing()
        if (method === 'DELETE') held.splice(held.indexOf(found), 1)

        return method === 'DELETE'
          ? new Response(null, { status: 204 })
          : Response.json(snapshot(found))
      }
      if (kind !== 'machines' || !id || !machines[id]) return missing()
      if (rest === 'snapshots') {
        const created = {
          id: `sn_${String(held.length + 1)}`,
          name: JSON.parse(body).name,
          sourceMachineId: id,
        }

        held.push(created)

        return Response.json(snapshot(created), { status: 201 })
      }
      if (rest === 'restore')
        return Response.json({ id: 'op_1', state: 'running' }, { status: 202 })
      if (rest === 'stop' || rest === 'start') {
        machines[id] = rest === 'stop' ? 'stopped' : 'running'

        return Response.json({ id: `op_${rest}`, type: rest, state: 'succeeded' }, { status: 202 })
      }

      return Response.json(machine(id))
    },
    { preconnect: globalThis.fetch.preconnect },
  )
  const conn: ConnectionOptions = { apiKey: 'test', apiUrl: 'https://instabox.test', fetch }

  return { conn, sent, snapshots: held }
}
