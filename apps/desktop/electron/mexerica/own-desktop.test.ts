// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isBrowserApp,
  isOwnApp,
  isOwnDesktop,
  isOwnWebPage,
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

test('a page of the app is told by its title or by the address the app serves', () => {
  const origins = ['http://localhost:5173/']

  assert.equal(isOwnWebPage({ title: 'Mexerica' }), true)
  assert.equal(isOwnWebPage({ title: 'Mexerica — Conversa' }), true)
  assert.equal(isOwnWebPage({ title: 'Mexerica: Configurações' }), true)
  assert.equal(isOwnWebPage({ url: 'http://127.0.0.1:5173/chat' }, origins), true)
  assert.equal(isOwnWebPage({ url: 'http://[::1]:5173/' }, origins), true)
  assert.equal(isOwnWebPage({ url: 'http://localhost:5174/' }, origins), false)
  assert.equal(isOwnWebPage({ url: 'https://localhost:5173/' }, origins), false)
  assert.equal(isOwnWebPage({ url: 'not a url' }, origins), false)
})

test('a title that only mentions the product elsewhere is not a page of the app', () => {
  for (const title of [
    'mexerica — Visual Studio Code',
    'Mexericas da feira',
    'Notas sobre Mexerica',
    'Mexerica2 docs',
    '',
  ])
    assert.equal(isOwnWebPage({ title }), false, title)
})

test('browsers are told by bundle, name or executable', () => {
  assert.equal(isBrowserApp({ bundleId: 'com.google.Chrome' }), true)
  assert.equal(isBrowserApp({ name: 'Safari' }), true)
  assert.equal(isBrowserApp({ path: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' }), true)
  assert.equal(isBrowserApp({ name: 'Calculator' }), false)
})
