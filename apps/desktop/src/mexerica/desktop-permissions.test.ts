// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { buildAtlasError } from '../../electron/atlas/error.ts'
import { setMessages, t } from '../../electron/main/i18n.ts'
import { startHost } from '../../electron/main/local-runtime/mac-screen.ts'
import {
  localizeDesktopOpenError,
  screenHostPermissionError,
} from '../../electron/mexerica/desktop-permission-error.ts'
import { decideErrorToast, parseAtlasError } from '../api/errors.ts'
import { loadAllLocalesForTest } from '../i18n/loadAllLocalesForTest.ts'

import { BRAND_NAME } from './brand.ts'
import { ACCESSIBILITY_REQUIRED, SCREEN_RECORDING_REQUIRED } from './desktop-permissions.ts'

const MESSAGES = loadAllLocalesForTest()

test('stopping screen sharing explains the wait without asking for new permissions', () => {
  setMessages(MESSAGES['pt-BR'])
  const failure = screenHostPermissionError(3)

  assert.ok(failure)
  const shown = parseAtlasError(
    localizeDesktopOpenError(buildAtlasError(failure.message, 'agent_instance_failed')),
  )

  assert.equal(shown.code, 'mac_sharing_stopped')
  assert.match(shown.message, /dois minutos/u)
})

test('macOS permission failures reach the toast in Portuguese with the product name', () => {
  setMessages(MESSAGES['pt-BR'])

  for (const [exitCode, code, label] of [
    [20, SCREEN_RECORDING_REQUIRED, 'Gravação de Tela'],
    [21, ACCESSIBILITY_REQUIRED, 'Acessibilidade'],
  ] as const) {
    const failure = screenHostPermissionError(exitCode)

    assert.ok(failure)
    assert.ok(failure.message.includes(BRAND_NAME))
    assert.doesNotMatch(failure.message, /Nuphos/i)

    const error = localizeDesktopOpenError(
      buildAtlasError(failure.message, 'agent_instance_failed'),
    )
    const shown = decideErrorToast(error)

    assert.equal(parseAtlasError(error).code, code)
    assert.equal(shown.action, 'show')
    assert.ok(shown.description.includes(`Ajustes do Sistema > Privacidade e Segurança > ${label}`))
    assert.ok(shown.description.includes(BRAND_NAME))
    assert.doesNotMatch(shown.description, /Nuphos|_required/i)
  }
})

test('older hosts do not leak the old brand and unrelated errors are not reclassified', () => {
  const legacy = buildAtlasError(
    'Screen Recording is not allowed for Nuphos yet',
    'agent_instance_failed',
  )
  const shown = parseAtlasError(localizeDesktopOpenError(legacy))

  assert.equal(shown.code, 'agent_instance_failed')
  assert.ok(shown.message.includes(BRAND_NAME))
  assert.doesNotMatch(shown.message, /Nuphos/i)
  assert.equal(screenHostPermissionError(1), undefined)

  const unrelated = buildAtlasError('The computer disconnected.', 'runtime_offline')

  assert.equal(localizeDesktopOpenError(unrelated), unrelated)
})

test('permission failure identifies the installed private pilot and allows retry', () => {
  setMessages(MESSAGES['pt-BR'])
  const failure = screenHostPermissionError(20, true)

  assert.ok(failure)
  const shown = parseAtlasError(
    localizeDesktopOpenError(buildAtlasError(failure.message, 'agent_instance_failed')),
  )

  assert.equal(shown.code, SCREEN_RECORDING_REQUIRED)
  assert.match(shown.message, /Mexerica Piloto Privado/)
  assert.match(shown.message, /tente de novo/)
})

test(
  'the bundled helper exit status becomes a permission diagnostic without reading stderr',
  {
    skip: process.platform === 'win32',
  },
  async () => {
    const pool = mkdtempSync(join(tmpdir(), 'screen-permission-'))

    try {
      const binary = join(pool, 'mac-screen-host')

      writeFileSync(binary, '#!/bin/sh\necho arbitrary >&2\nexit 20\n', { mode: 0o700 })
      await assert.rejects(startHost(pool, binary), screenHostPermissionError(20))
    } finally {
      rmSync(pool, { recursive: true, force: true })
    }
  },
)

test('native screen, automation and microphone permission text stays free of the upstream name', () => {
  const captureSource = readFileSync(
    new URL('../../local-runtime/mac-screen-host.swift', import.meta.url),
    'utf8',
  )
  const permissionChecks = captureSource
    .split('// MARK: - Socket')[0]
    .split('let permissionHolder')[1]
  const automation = readFileSync(
    new URL('../../local-runtime/computer-use-permission.swift', import.meta.url),
    'utf8',
  )
  const metadata = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  const usage = metadata.build.mac.extendInfo

  assert.match(permissionChecks, /fail\("Allow Screen Recording[^"]+", code: 20\)/u)
  assert.match(permissionChecks, /fail\("Allow Accessibility[^"]+", code: 21\)/u)
  assert.doesNotMatch(permissionChecks, /Nuphos/i)
  assert.doesNotMatch(
    automation
      .split('\n')
      .filter((line) => line.includes('fputs'))
      .join('\n'),
    /Nuphos/i,
  )
  assert.equal(metadata.build.productName, BRAND_NAME)
  for (const description of [
    usage.NSAppleEventsUsageDescription,
    usage.NSMicrophoneUsageDescription,
    usage.NSSpeechRecognitionUsageDescription,
  ]) {
    assert.ok(description.includes(BRAND_NAME))
    assert.doesNotMatch(description, /Nuphos/i)
  }
  assert.doesNotMatch(
    t('Allow Nuphos to use the microphone in System Settings, then try again.'),
    /Nuphos/i,
  )
})
