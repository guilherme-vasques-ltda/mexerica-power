import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

import { Window } from 'happy-dom'

import { REPORT_SNAPSHOT, snapshotOf } from './snapshot.ts'

test('printed markup carries live filters and print styles but no scripts or passwords', async () => {
  const dom = new Window()
  const { document } = dom

  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })

  document.body.innerHTML = `<style media="print">nav{display:none}</style>
    <input type="password" value="private"><input type="checkbox">
    <select><option selected>East</option><option>West</option></select>
    <textarea>Old</textarea><p>R$ 125,00</p>`
  document.body.appendChild(document.createElement('script'))
  document.querySelector('textarea')!.value = 'Novo'
  document.querySelector('select')!.selectedIndex = 1
  document.querySelector('input[type=checkbox]')!.setAttribute('checked', '')
  const parent = {}
  let listener!: (event: unknown) => void

  // eslint-disable-next-line sonarjs/code-eval -- exercises only our fixed bootstrap, without page scripts
  runInNewContext(REPORT_SNAPSHOT, {
    window: {
      addEventListener: (_: string, receive: typeof listener) => {
        listener = receive
      },
    },
    document,
    parent,
  })
  const result = await snapshotOf({
    postMessage: (data: string, _: string, ports: MessagePort[]) => {
      listener({ source: parent, data, ports })
    },
  } as unknown as globalThis.Window)

  assert.match(result, /<option selected="">West/)
  assert.match(result, /<textarea>Novo/)
  assert.match(result, /media="print"/)
  assert.match(result, /R\$ 125,00/)
  assert.doesNotMatch(result, /<script|private|password/)
  assert.ok(document.querySelector('input[type=password]'), 'the live page is unchanged')
  await dom.happyDOM.close()
})

test('a failed or oversized snapshot never goes to the printer', async () => {
  for (const value of [null, '', 'x'.repeat(10 * 1024 * 1024 + 1)]) {
    const frame = {
      postMessage: (_: string, _target: string, [port]: MessagePort[]) => port!.postMessage(value),
    }

    await assert.rejects(
      snapshotOf(frame as unknown as globalThis.Window),
      /Invalid print snapshot/,
    )
  }
})
