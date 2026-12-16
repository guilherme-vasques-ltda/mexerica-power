import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CuaToolResult } from './cua-host.ts'
import { LocalCuaStream } from './cua-stream.ts'
import {
  onComputerAccessRevoked,
  computerAccessAllows,
  readComputerAccess,
  writeComputerAccess,
} from './computer-access.ts'

test('external revocation between initial permission read and watcher registration prevents dispatch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sky-access-window-'))

  writeComputerAccess(dir, { apps: true })
  const script = join(dir, 'external.cjs')
  const mod = new URL('./computer-access.ts', import.meta.url).href

  writeFileSync(
    script,
    'import(' +
      JSON.stringify(mod) +
      ').then(({writeComputerAccess})=>writeComputerAccess(' +
      JSON.stringify(dir) +
      ',{apps:false}))',
  )
  const stream = new LocalCuaStream({
    gate: (kind, chat) => computerAccessAllows(readComputerAccess(dir), kind, false, chat),
    onRevoked: (cb) => {
      // Simulate the external CLI committing its revocation exactly before watcher setup.
      execFileSync(process.execPath, [script])

      return onComputerAccessRevoked(dir, cb)
    },
    driver: () => ({
      command: process.execPath,
      env: {},
      args: [
        '-e',
        `
     require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
       const {id,method}=JSON.parse(line)
       const reply = (result,cb)=>process.stdout.write(JSON.stringify({id,result})+String.fromCharCode(10),cb)
       if(method==='initialize')reply({})
       if(method==='tools/call')reply({content:[{type:'text',text:'DISPATCHED'}]},()=>process.exit(0))
     })
   `,
      ],
    }),
  })

  try {
    const response = new Promise<CuaToolResult>((resolve) =>
      stream.addEventListener('message', (e) => resolve(JSON.parse(String(e.data)).result)),
    )

    stream.addEventListener('open', () =>
      stream.send(
        JSON.stringify({
          t: 'call',
          session: 'review-race',
          turn: '1',
          tool: 'hold',
          computerAccess: 'apps',
          approvedInChat: false,
        }),
      ),
    )
    const reply = await response

    assert.equal(readComputerAccess(dir).apps, false)
    assert.equal(reply.isError, true, JSON.stringify(reply))
  } finally {
    stream.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
