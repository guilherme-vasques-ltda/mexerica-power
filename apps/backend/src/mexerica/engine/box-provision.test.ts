import { expect, test } from 'bun:test'

import { enrollIsolatedBox, resumeIsolatedBox } from './box-provision'

const image = {
  template: 'sn_fixture',
  artifacts: {
    worker: '1'.repeat(64),
    engineHost: '2'.repeat(64),
    piChild: '3'.repeat(64),
    confinement: '4'.repeat(64),
  },
}
const device = {
  userId: 'owner',
  deviceId: 'computer',
  teamId: 'team',
  apiUrl: 'https://example.invalid',
}

function fixture(failure = '') {
  const steps: string[] = []
  const visit = (name: string) => {
    steps.push(name)
    if (failure === name) throw new Error('fixture failure')
  }

  return {
    steps,
    deps: {
      execute: async (script: string, input?: string) => {
        expect(script).not.toContain('mxe_')
        if (input) {
          const packet = JSON.parse(input)

          expect(packet.userId).toBe(device.userId)
          expect(packet.deviceId).toBe(device.deviceId)
          expect(packet.credential.startsWith('mxe_')).toBe(true)
          expect(packet.join).toBe('join-fixture')
          visit('enroll')
        } else if (script.includes('BOX_PROBE')) visit('proof')
        else if (script.includes('GetConnectionUnixProcessID')) visit('unlocked')
        else if (script.includes('useradd --system')) visit('install')
        else if (script.endsWith('engine-host activate')) visit('enable')
        else visit('start')

        return { exitCode: 0, stdout: input ? Buffer.alloc(32, 1).toString('base64') : '' }
      },
      issue: async () => {
        visit('issue')

        return 'join-fixture'
      },
      bind: async (value: { credentialHash: string; active: boolean }) => {
        expect(value.active).toBe(false)
        expect(value.credentialHash).not.toContain('mxe_')
        visit('bind')
      },
      activate: async () => {
        visit('activate')
      },
      deactivate: async () => {
        visit('revoke')
      },
      joined: async () => {
        visit('joined')
      },
    },
  }
}

test('only a proven isolated host receives enrollment material and becomes available', async () => {
  const { steps, deps } = fixture()

  await enrollIsolatedBox(image, device, deps)
  expect(steps).toEqual([
    'install',
    'unlocked',
    'start',
    'proof',
    'issue',
    'bind',
    'enroll',
    'joined',
    'proof',
    'activate',
    'enable',
  ])
})

test('a failed isolation check never issues the enrollment or starts the legacy host', async () => {
  const { steps, deps } = fixture('proof')

  await expect(enrollIsolatedBox(image, device, deps)).rejects.toThrow()
  expect(steps).toEqual(['install', 'unlocked', 'start', 'proof'])
})

test('a failed join or replaced host never receives an active grant', async () => {
  for (const error of ['bind', 'enroll', 'joined']) {
    const { deps, steps } = fixture(error)

    await expect(enrollIsolatedBox(image, device, deps)).rejects.toThrow()
    expect(steps).not.toContain('activate')
  }
})

test('resume validates the live service again before permitting any read', async () => {
  const { deps, steps } = fixture('proof')

  await expect(resumeIsolatedBox(image, 'installation', deps)).rejects.toThrow()
  expect(steps).toEqual(['unlocked', 'start', 'proof'])
})

test('an unconfirmed local activation withdraws the new grant', async () => {
  const { deps, steps } = fixture('enable')

  await expect(resumeIsolatedBox(image, 'installation', deps)).rejects.toThrow()
  expect(steps).toEqual(['unlocked', 'start', 'proof', 'activate', 'enable', 'revoke'])
})

test('an isolated resume refuses a locked keyring without starting or activating Engine', async () => {
  const { deps, steps } = fixture('unlocked')

  await expect(resumeIsolatedBox(image, 'installation', deps)).rejects.toMatchObject({
    code: 'box_unlock_required',
  })
  expect(steps).toEqual(['unlocked'])
})

test('a locked keyring never starts Engine or receives enrollment material', async () => {
  const { deps, steps } = fixture('unlocked')

  await expect(enrollIsolatedBox(image, device, deps)).rejects.toMatchObject({
    code: 'box_unlock_required',
  })
  expect(steps).toEqual(['install', 'unlocked'])
})
