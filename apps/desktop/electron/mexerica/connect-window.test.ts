import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('electron', { namedExports: { BrowserWindow: Object } })

const { connectNavigation, frameNavigation } = await import('./connect-window.ts')

const isReturn = (url: string) => url.startsWith('mexerica://composio-connection')

test('the connect window loads https pages and stops at the return link', () => {
  assert.equal(connectNavigation('https://connect.composio.dev/link/x', isReturn), 'allow')
  assert.equal(connectNavigation('https://accounts.google.com/o/oauth2', isReturn), 'allow')
  assert.equal(
    connectNavigation('mexerica://composio-connection?state=s&code=c', isReturn),
    'return',
  )
})

test('any other scheme, or a link carrying a login, never loads there', () => {
  for (const url of [
    'http://connect.composio.dev/link/x',
    'file:///etc/passwd',
    'mexerica://open?path=/x',
    'nuphos://composio-connection?state=s',
    'https://user:pass@connect.composio.dev/',
    'not a url',
  ])
    assert.equal(connectNavigation(url, isReturn), 'block', url)
})

test('a frame inside the page loads https or starts empty, nothing inline; a return there ends it', () => {
  for (const url of ['https://www.google.com/recaptcha', 'about:blank'])
    assert.equal(frameNavigation(url, isReturn), 'allow', url)
  for (const url of [
    'about:srcdoc',
    'data:text/html,x',
    'blob:https://a/b',
    'http://a.example/',
    'file:///etc/passwd',
    'mexerica://open?path=/x',
  ])
    assert.equal(frameNavigation(url, isReturn), 'block', url)
  assert.equal(frameNavigation('mexerica://composio-connection?state=s', isReturn), 'return')
})
