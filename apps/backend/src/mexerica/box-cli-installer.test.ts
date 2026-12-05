import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { config } from '@/config'
import {
  BOX_INSTALL_COMMAND,
  boxesAvailable,
  boxesReachable,
  downloadEnv,
} from '@/lib/agent/devices/box-instabox-client'
import { installerSignatureCheck } from '@/mexerica/join-command'

const saved = {
  instabox: config.box.instabox,
  downloadUrl: config.box.downloadUrl,
  cliInstallUrl: config.agent.cliInstallUrl,
  publicBackendUrl: config.agent.publicBackendUrl,
}

beforeEach(() => {
  config.box.instabox = { apiKey: 'test-key' }
  config.box.downloadUrl = undefined
  config.agent.publicBackendUrl = 'https://api.example.test'
})

afterEach(() => {
  config.box.instabox = saved.instabox
  config.box.downloadUrl = saved.downloadUrl
  config.agent.cliInstallUrl = saved.cliInstallUrl
  config.agent.publicBackendUrl = saved.publicBackendUrl
})

describe('Box CLI installer', () => {
  test('without a Mexerica installer no Box is offered, even with an instabox key', () => {
    config.agent.cliInstallUrl = undefined
    expect(boxesAvailable()).toBe(false)
    expect(downloadEnv()).toEqual({})
  })

  test('an existing Box still starts without an installer, since starting installs nothing', () => {
    config.agent.cliInstallUrl = undefined
    expect(boxesReachable()).toBe(true)
  })

  test('the installer is fetched without redirects into a file, and a failed fetch fails the step', () => {
    expect(BOX_INSTALL_COMMAND).toContain('--max-redirs 0')
    expect(BOX_INSTALL_COMMAND).toContain(`-w '%{http_code}'`)
    // Its own line, so a download cut after a 200 header still stops the step under set -e.
    expect(BOX_INSTALL_COMMAND).toContain('\n[ "$cli_status" = 200 ]\n')
    expect(BOX_INSTALL_COMMAND).toContain('MEXERICA_INSTALL_ALIAS=1 sh "$cli_installer"')
    expect(BOX_INSTALL_COMMAND).not.toMatch(/MEXERICA_CLI_INSTALL_URL"\s*\|/u)
    expect(BOX_INSTALL_COMMAND.startsWith('set -e\n')).toBe(true)
  })

  test('an installer off the Mexerica hosts is not used', () => {
    config.agent.cliInstallUrl = 'https://nuphos.ai/install'
    expect(boxesAvailable()).toBe(false)
    expect(downloadEnv()).not.toHaveProperty('MEXERICA_CLI_INSTALL_URL')
  })

  test('the configured Mexerica installer reaches the Box and offers it', () => {
    config.agent.cliInstallUrl = 'https://www.mexerica.app/install'
    config.box.downloadUrl = 'https://mirror.example.test/cli'
    expect(boxesAvailable()).toBe(true)
    expect(downloadEnv()).toEqual({
      MEXERICA_CLI_INSTALL_URL: 'https://www.mexerica.app/install',
      NUPHOS_DOWNLOAD_URL: 'https://mirror.example.test/cli',
    })
  })

  test('the installer runs only after its release signature is checked', () => {
    const check = BOX_INSTALL_COMMAND.indexOf(
      installerSignatureCheck('"$cli_installer"', '"$MEXERICA_CLI_INSTALL_URL"'),
    )

    expect(check).toBeGreaterThan(BOX_INSTALL_COMMAND.indexOf('[ "$cli_status" = 200 ]'))
    expect(check).toBeLessThan(BOX_INSTALL_COMMAND.indexOf('sh "$cli_installer"'))
  })

  const opensslEd25519 = /^OpenSSL [3-9]/u.test(
    spawnSync('/bin/sh', ['-c', 'openssl version'], { encoding: 'utf8' }).stdout ?? '',
  )

  test.skipIf(process.platform === 'win32' || !opensslEd25519)(
    'the signature check passes only the installer signed for cli/install.sh by the key',
    () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'installer-signature-'))
      const { privateKey, publicKey } = generateKeyPairSync('ed25519')
      const key = {
        pem: publicKey.export({ type: 'spki', format: 'pem' }).trim().split('\n'),
        ssh: 'ssh-ed25519 unused',
      }
      const installer = '#!/bin/sh\necho installed\n'
      const signed = (name: string, bytes: string, by = privateKey) =>
        sign(null, Buffer.from(`mexerica-release:${name}\n${bytes}`), by).toString('base64')

      try {
        // The signature comes from the fake site: curl copies site/<name> to -o.
        mkdirSync(path.join(dir, 'bin'))
        writeFileSync(
          path.join(dir, 'bin', 'curl'),
          '#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; https://*) url=$1;; esac; shift; done\ncp "$SITE/${url##*/}" "$out"\n',
        )
        chmodSync(path.join(dir, 'bin', 'curl'), 0o700)
        writeFileSync(path.join(dir, 'installer'), installer)
        const run = (signature: string) => {
          writeFileSync(path.join(dir, 'install.sig'), signature)

          return spawnSync(
            '/bin/sh',
            [
              '-c',
              `set -e; ${installerSignatureCheck('"$DIR/installer"', "'https://download.example/install'", key)}; echo checked`,
            ],
            {
              encoding: 'utf8',
              env: { PATH: `${dir}/bin:/usr/bin:/bin`, DIR: dir, SITE: dir },
            },
          )
        }

        expect(run(signed('cli/install.sh', installer)).stdout).toBe('checked\n')
        expect(run(signed('cli/latest', installer)).status).not.toBe(0)
        expect(run(signed('cli/install.sh', 'other')).status).not.toBe(0)
        expect(
          run(signed('cli/install.sh', installer, generateKeyPairSync('ed25519').privateKey))
            .status,
        ).not.toBe(0)
        expect(run('').status).not.toBe(0)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
})
