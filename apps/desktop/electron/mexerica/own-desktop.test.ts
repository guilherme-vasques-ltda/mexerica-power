// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isBrowserApp,
  isOwnApp,
  isOwnDesktop,
  isOwnSurface,
  isOwnWebPage,
  ownOrigins,
  registerOwnOrigins,
  registerOwnProcesses,
} from './own-desktop.ts'

test('the app is told by its process, its helpers, its bundle and its executable', () => {
  registerOwnProcesses(() => [4242, 4343])
  try {
    assert.equal(isOwnApp({ pid: process.pid }), true)
    assert.equal(isOwnApp({ pid: 4343, name: 'Renderer' }), true)
    assert.equal(isOwnApp({ bundleId: 'computer.mexerica.desktop' }), true)
    assert.equal(isOwnApp({ bundleId: 'Computer.Mexerica.Desktop.helper.Renderer' }), true)
    assert.equal(isOwnApp({ name: 'Mexerica' }), true)
    assert.equal(
      isOwnApp({
        path: '/Applications/Mexerica.app/Contents/Frameworks/Mexerica Helper (GPU).app/Contents/MacOS/Mexerica Helper (GPU)',
      }),
      true,
    )
    assert.equal(isOwnApp({ path: 'C:\\Program Files\\Mexerica\\Mexerica.exe' }), true)
    assert.equal(isOwnDesktop(4242, ''), true)
  } finally {
    registerOwnProcesses(() => [])
  }
})

test('another app with a similar name, or a process the app does not run, is not the app', () => {
  for (const app of [
    { pid: 4242 },
    { name: 'Mexericas Notes' },
    { name: 'Calculator' },
    { bundleId: 'computer.mexerica.desktopx' },
    { bundleId: 'com.example.mexerica' },
    { path: '/Applications/Notes.app/Contents/MacOS/Notes' },
    {},
  ])
    assert.equal(isOwnApp(app), false, JSON.stringify(app))
})

test('a broken process list never makes a stranger the app nor throws', () => {
  registerOwnProcesses(() => {
    throw new Error('gone')
  })
  try {
    assert.equal(isOwnApp({ pid: 99 }), false)
    assert.equal(isOwnApp({ pid: process.pid }), true)
  } finally {
    registerOwnProcesses(() => [])
  }
})

test('a page of the app is told by its address, never by its title', () => {
  const origins = ['http://localhost:5173/', 'https://api.example.test']

  assert.equal(isOwnWebPage('https://api.example.test/device-approval?code=1', origins), true)
  assert.equal(isOwnWebPage('http://127.0.0.1:5173/chat', origins), true)
  assert.equal(isOwnWebPage('http://[::1]:5173/', origins), true)
  assert.equal(isOwnWebPage('app://./index.html', origins), true)
  assert.equal(isOwnWebPage('https://news.example.org/Mexerica', origins), false)
  assert.equal(isOwnWebPage('http://localhost:5174/', origins), false)
  assert.equal(isOwnWebPage('https://api.example.test:8443/', origins), false)
})

test("a page whose address is missing or unreadable counts as the app's", () => {
  for (const url of [undefined, null, '', 'not a url'])
    assert.equal(isOwnWebPage(url, ['https://api.example.test']), true, String(url))
})

test("the registered servers are the app's origins, and a broken source never throws", () => {
  registerOwnOrigins(() => ['https://api.example.test/v1', 'nonsense'])
  try {
    assert.deepEqual(ownOrigins(), ['https://api.example.test'])
    assert.equal(isOwnWebPage('https://api.example.test/approve'), true)
    registerOwnOrigins(() => {
      throw new Error('gone')
    })
    assert.deepEqual(ownOrigins(), [])
  } finally {
    registerOwnOrigins(() => [])
  }
})

test("a browser window is the app's unless a trusted address proves its page is not", () => {
  registerOwnOrigins(() => ['https://api.example.test'])
  try {
    const chrome = { appPid: 9, bundleId: 'com.google.Chrome', appName: 'Google Chrome' }

    assert.equal(isOwnSurface(chrome), true, 'no address: unproven')
    assert.equal(isOwnSurface(chrome, null), true)
    assert.equal(isOwnSurface(chrome, 'https://api.example.test/device-approval'), true)
    assert.equal(isOwnSurface(chrome, 'https://news.example.org/'), false)
    assert.equal(
      isOwnSurface({ appPid: 9, bundleId: 'com.apple.calculator', appName: 'Calculator' }),
      false,
    )
  } finally {
    registerOwnOrigins(() => [])
  }
})

test('browsers are told by bundle, name or executable', () => {
  assert.equal(isBrowserApp({ bundleId: 'com.google.Chrome' }), true)
  assert.equal(isBrowserApp({ name: 'Safari' }), true)
  assert.equal(isBrowserApp({ path: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' }), true)
  assert.equal(isBrowserApp({ name: 'Calculator' }), false)
})

test('less known browsers are told too, and not the other apps of who makes them', () => {
  for (const app of [
    { bundleId: 'com.openai.atlas', name: 'ChatGPT Atlas' },
    { bundleId: 'net.imput.helium', name: 'Helium' },
    { bundleId: 'com.sigmaos.sigmaos.macos', name: 'SigmaOS' },
    { bundleId: 'net.mullvad.mullvadbrowser', name: 'Mullvad Browser' },
    { bundleId: 'ru.yandex.desktop.yandex-browser', name: 'Yandex' },
    { bundleId: 'com.electron.min', name: 'Min' },
    { bundleId: 'org.mozilla.floorp', name: 'Floorp' },
  ])
    assert.deepEqual(
      [isBrowserApp({ bundleId: app.bundleId }), isBrowserApp({ name: app.name })],
      [true, true],
      app.name,
    )
  for (const app of [
    { bundleId: 'com.openai.chat', name: 'ChatGPT' },
    { bundleId: 'net.mullvad.vpn', name: 'Mullvad VPN' },
    { bundleId: 'ru.yandex.desktop.disk2', name: 'Yandex.Disk' },
    { bundleId: 'com.electron.minutes', name: 'Minutes' },
  ])
    assert.equal(isBrowserApp(app), false, app.name)
})
