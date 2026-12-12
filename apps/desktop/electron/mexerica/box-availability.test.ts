import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const account = { api: 'https://api.example.test' }
let approved = true
let list: unknown = { devices: [] }

mock.module('../account-request.ts', {
  namedExports: { signedIn: async () => account, stillCurrent: () => {} },
})
mock.module('../api-endpoint.ts', { namedExports: { isApprovedBoxOrigin: () => approved } })
mock.module('../atlas/client.ts', { namedExports: { call: async () => list } })

const { listAgentDevices, requireBoxes } = await import('./box-availability.ts')

test('a server from before team-account-only Boxes reads as the deployment offering them or not', async () => {
  approved = true
  list = { devices: [], boxAvailable: true }
  assert.deepEqual(await listAgentDevices(), {
    devices: [],
    boxAvailable: true,
    boxTeamAccountOnly: false,
  })
  await assert.doesNotReject(requireBoxes())
  list = { devices: [] }
  await assert.rejects(requireBoxes())
})

test('a server with Boxes only on team accounts offers them without the deployment plan', async () => {
  approved = true
  list = { devices: [], boxAvailable: false, boxTeamAccountOnly: true }
  assert.deepEqual(await listAgentDevices(), {
    devices: [],
    boxAvailable: false,
    boxTeamAccountOnly: true,
  })
  await assert.doesNotReject(requireBoxes())
})

test('a server off the approved origins offers no Boxes either way', async () => {
  approved = false
  list = { devices: [], boxAvailable: true, boxTeamAccountOnly: true }
  assert.deepEqual(await listAgentDevices(), {
    devices: [],
    boxAvailable: false,
    boxTeamAccountOnly: false,
  })
  await assert.rejects(requireBoxes())
})
