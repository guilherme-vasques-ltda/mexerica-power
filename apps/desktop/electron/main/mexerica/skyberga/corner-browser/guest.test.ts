import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

type BeforeRequest = NonNullable<Parameters<Electron.WebRequest['onBeforeRequest']>[0]>
const beforeRequest = mock.fn<(listener: BeforeRequest) => void>()
const beforeHeaders = mock.fn()

mock.module('electron', {
  namedExports: {
    session: {
      fromPartition: () => ({
        setPermissionCheckHandler() {},
        setPermissionRequestHandler() {},
        setDevicePermissionHandler() {},
        setDisplayMediaRequestHandler() {},
        setCertificateVerifyProc() {},
        on() {},
        webRequest: { onBeforeRequest: beforeRequest, onBeforeSendHeaders: beforeHeaders },
        async setProxy() {},
      }),
    },
    WebContentsView: class {
      webContents = {
        setWebRTCIPHandlingPolicy() {},
        setWindowOpenHandler() {},
        on() {},
        once() {},
        isDestroyed: () => false,
        close() {},
      }
    },
  },
})
mock.module('./egress.ts', {
  namedExports: { openEgress: async () => ({ proxyRules: '', close() {} }) },
})

const { createTemporaryGuest } = await import('./guest.ts')

test('with message confirmation disabled, the guest keeps its existing request hook and manual handoff', async (t) => {
  const guest = await createTemporaryGuest(new AbortController().signal)

  t.after(() => guest.close())
  assert.equal(guest.sending, undefined)
  assert.equal(beforeHeaders.mock.callCount(), 0)
  assert.equal(beforeRequest.mock.callCount(), 1)
  const listener = beforeRequest.mock.calls[0]!.arguments[0]
  const ask = (method: string) =>
    new Promise<boolean | undefined>((resolve) => {
      listener(
        { method, url: 'https://example.org/' } as Electron.OnBeforeRequestListenerDetails,
        (result) => resolve(result.cancel),
      )
    })

  assert.equal(await ask('GET'), false)
  assert.equal(await ask('POST'), true)
  guest.manual(true)
  assert.equal(await ask('POST'), false)
})
