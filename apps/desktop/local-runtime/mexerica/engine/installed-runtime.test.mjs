import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'

test(
  'the installed Desktop interpreter enforces worker permissions',
  {
    skip: !process.env.MEXERICA_TEST_WORKSPACE_RESOURCES,
  },
  () => {
    assert.ok(process.versions.electron)
    const expected = path.resolve(process.env.MEXERICA_TEST_WORKSPACE_RESOURCES, '../mexerica')

    assert.equal(process.execPath, expected)
    const check = `
    const denied = ['child', 'worker', 'addons', 'fs.read', 'fs.write']
    if (!process.versions.electron || !process.permission ||
        denied.some(kind => process.permission.has(kind))) process.exit(1)
    try { require('node:fs').readFileSync('/etc/os-release'); process.exit(1) }
    catch (error) { if (error.code !== 'ERR_ACCESS_DENIED') process.exit(1) }
  `

    execFileSync(process.execPath, ['--permission', '-e', check], {
      env: { ELECTRON_RUN_AS_NODE: '1', PATH: '', PI_OFFLINE: '1' },
      timeout: 10000,
      stdio: 'ignore',
    })
  },
)
