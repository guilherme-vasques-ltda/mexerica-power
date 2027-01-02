import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { rootCertificates } from 'node:tls'
import { createSendNetwork } from './network.ts'

const start = new URL('https://example.org/contact')

type BeforeHeaders = Parameters<Electron.WebRequest['onBeforeSendHeaders']>[0]

test('the certificate pin accepts Chromium’s actual trusted result, never a verification error', () => {
  const session = { webRequest: { onBeforeSendHeaders() {} } } as unknown as Electron.Session
  const network = createSendNetwork(session, () => undefined)
  const [data, other] = rootCertificates
  const observed = {
    hostname: start.hostname,
    validatedCertificate: { data },
    verificationResult: 'net::OK',
    errorCode: 0,
  } as Electron.Request

  network.rememberCertificate({
    ...observed,
    errorCode: -202,
    verificationResult: 'net::ERR_CERT_AUTHORITY_INVALID',
  })
  assert.equal(network.pin(start), null)
  network.rememberCertificate(observed)
  assert.equal(network.pin(start)?.fingerprint, new X509Certificate(data!).fingerprint256)
  network.rememberCertificate({
    ...observed,
    validatedCertificate: { ...observed.validatedCertificate, data: other! },
  })
  assert.equal(network.pin(start), null)
})

test('opening a fresh page permits its GET and redirects, then restores its resources without replaying a POST', async () => {
  let headers: BeforeHeaders
  const web = {
    webRequest: {
      onBeforeSendHeaders(listener: BeforeHeaders) {
        headers = listener
      },
    },
  } as Electron.Session
  const page = Object.assign(new EventEmitter(), {
    id: 1,
    isDestroyed: () => false,
    navigationHistory: { clear: () => history++ },
    async loadURL(url: string) {
      assert.equal(url, start.href)
      assert.equal(network.allows(request(url, 8, 'POST')), false)
      assert.equal(network.allows(request('https://example.org/old', 9)), false)
      assert.equal(network.allows(request(url, 2)), true)
      const login = 'https://example.org/sign-in'

      assert.equal(network.allows(request(login, 2)), true)
      assert.equal(network.allows(request(login, 3)), false)
      headers?.(request(login, 2), (result) => assert.equal(result.cancel, false))
      headers?.(request(login, 3), (result) => assert.equal(result.cancel, true))
      page.emit('did-navigate')
      assert.equal(network.allows(request('https://example.org/site.css', 4)), undefined)
    },
  })
  let history = 0
  const network = createSendNetwork(web, () => page as unknown as Electron.WebContents)
  const request = (url: string, id: number, method = 'GET') =>
    ({
      url,
      id,
      method,
      resourceType: 'mainFrame',
      webContentsId: page.id,
    }) as Electron.OnBeforeRequestListenerDetails & Electron.OnBeforeSendHeadersListenerDetails

  assert.equal(await network.fresh(new URL(`${start.href}#message`)), true)
  assert.equal(history, 1)
})
