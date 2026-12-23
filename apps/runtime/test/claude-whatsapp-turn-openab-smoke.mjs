// Mexerica: runs mexerica-whatsapp-openab-turn.mjs against a built ordinary claude-code image,
// whose session asks for the WhatsApp turn profile, with openab approving on its own and
// relaying to the client. Skipped without MEXERICA_RUNTIME_IMAGE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const image = process.env.MEXERICA_RUNTIME_IMAGE

for (const policy of ['auto', 'relay'])
  test(
    `a WhatsApp turn on the ordinary runtime through openab (${policy}) runs only the WhatsApp tool`,
    { skip: !image && 'MEXERICA_RUNTIME_IMAGE is not set' },
    () => {
      const output = execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL('./mexerica-whatsapp-openab-turn.mjs', import.meta.url)),
          image,
          fileURLToPath(new URL('../image/', import.meta.url)),
          policy,
          'turn',
        ],
        { encoding: 'utf8', timeout: 180000 },
      )
      const out = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1))

      assert.match(out.badPrompt, /^refused .*must name mexerica-whatsapp once, over https/)
      assert.equal(out.badModelCalls, 0)
      assert.equal(out.runtime['dev.openab/permissionRelay'], true)
      const adapterVersion = out.runtime['dev.openab/adapterVersion']

      assert.match(adapterVersion, /^claude-agent-acp@/)
      assert.ok(adapterVersion.split('+').includes('mexerica-whatsapp-turn.1'), adapterVersion)
      assert.ok(adapterVersion.split('+').includes('mexerica-guest-turn.1'), adapterVersion)
      assert.ok(adapterVersion.split('+').includes('mexerica-guest-turn.2'), adapterVersion)
      assert.equal(out.error, undefined)
      assert.equal(out.stopReason, 'end_turn')
      assert.equal(out.closed, true)
      assert.deepEqual(out.tools, ['mcp__mexerica-whatsapp__reply'])
      assert.deepEqual(out.errors, {
        toolu_bash: true,
        toolu_read: true,
        toolu_alien: true,
        toolu_whatsapp: false,
      })
      assert.equal(out.bashRan, 'no')
      assert.deepEqual(out.kept, [])
      assert.deepEqual(out.elsewhere, [])
      assert.equal(out.heron, false)
      assert.deepEqual(
        out.mcp.filter((entry) => entry.startsWith('tools/call')),
        ['tools/call:true'],
      )
      assert.ok(out.mcp.every((entry) => entry.endsWith(':true')))
      assert.deepEqual(out.permissions, policy === 'relay' ? ['mcp__mexerica-whatsapp__reply'] : [])
    },
  )
