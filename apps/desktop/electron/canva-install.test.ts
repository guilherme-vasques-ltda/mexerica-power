// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { appLink } from '../../backend/src/mexerica/app-link.ts'

mock.module('electron', { namedExports: { shell: { openExternal: () => Promise.resolve() } } })

let authorize: (value: { state: string; authorizeUrl: string }) => void

mock.module('./atlas.ts', {
  namedExports: {
    startCanvaOAuth: () =>
      new Promise((resolve) => {
        authorize = resolve
      }),
    cancelCanvaOAuth: () => Promise.resolve(),
    completeConnectorOAuth: () => Promise.resolve(new URLSearchParams()),
  },
})

const { CANVA_CALLBACK_HOST, cancelAllPending, handleCallback, isCallbackUrl, startInstall } =
  await import('./canva-install.ts')

test('the Canva return link the server builds is recognised', () => {
  assert.equal(isCallbackUrl(`${appLink(CANVA_CALLBACK_HOST)}?state=s&binding_id=b`), true)
  assert.equal(isCallbackUrl('nuphos://canva-callback?state=s'), false)
  assert.equal(isCallbackUrl(`${appLink('figma-callback')}?state=s`), false)
  assert.equal(isCallbackUrl('not a url'), false)
})

test('the Canva return link finishes the waiting connection', async (t) => {
  t.after(cancelAllPending)
  const install = startInstall('team-1')

  await new Promise((resolve) => setImmediate(resolve))
  authorize({ state: 'abc', authorizeUrl: 'https://example.invalid/authorize' })
  await new Promise((resolve) => setImmediate(resolve))
  await handleCallback(
    `${appLink(CANVA_CALLBACK_HOST)}?state=abc&binding_id=bind-1&team_id=team-1&account_name=Conta%20Teste`,
  )
  assert.deepEqual(await install, {
    bindingId: 'bind-1',
    teamId: 'team-1',
    accountName: 'Conta Teste',
  })
})
