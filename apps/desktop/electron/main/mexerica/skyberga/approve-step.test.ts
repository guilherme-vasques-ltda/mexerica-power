// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isBarDestination } from '../../../../../../packages/skyberga/src/bar.ts'
import { approves } from '../../../../shared/mexerica/skyberga-saved/approves.ts'

import { asApproval, shownName } from './approve-step.ts'
import { readWorkSteps } from './work-step.ts'

const read = (step: object) => asApproval(readWorkSteps([step])![0]!)
const click = (label: string, action = 'click') => ({ action, role: 'AXButton', label })

test('a control that answers for the person is known in every language', () => {
  for (const label of (
    'Approve|Authorize app|Allow|Accept all|I agree|Decline|Deny|Sign|Aprovar (3)|Autorizar|Permitir|' +
    'Aceitar convite|Recusar|Rejeitar|Aprobar|Rechazar|Approuver|Accepter|Refuser|Approva|Rifiuta|' +
    'Genehmigen|Ablehnen|Zatwierdź|Odrzuć|Одобрить|Отклонить|Схвалити|Відхилити|批准|拒绝|核准|拒絕|承認|' +
    '承認する|拒否|승인|거부|อนุมัติ|ปฏิเสธ|Setujui|Tolak|स्वीकार करें|অনুমোদন করুন|منظور کریں|Emoneĩ'
  ).split('|'))
    assert.ok(approves(label), label)
  for (const label of (
    'Approved|Approvals|Aprovados|Aprovações (3)|Sign in|Sign up|Sign out|Inbox (3)|Save|Assinado|' +
    'Accepted|Design|Allowance|承認済み|承認待ち|승인됨|Permissões|Download'
  ).split('|'))
    assert.ok(!approves(label), label)
})

test('only a press is an approval, and what already asks keeps its own question', () => {
  assert.equal(read(click('Approve')).ends, 'approve')
  assert.equal(read(click('Approve', 'double_click')).ends, 'approve')
  assert.equal(read(click('Approve', 'right_click')).ends, null)
  assert.equal(read({ action: 'menu', menu: 'File > Accept' }).ends, 'approve')
  assert.equal(read(click('Accept and pay')).ends, 'send')
  assert.equal(read(click('Send')).ends, 'send')
})

test('a long name keeps its beginning and the number at its end', () => {
  const shown = shownName(
    read(
      click(
        'Approve every request of the finance team this month (128)'.replace(
          'every',
          'each and every',
        ),
      ),
    ),
  )

  assert.ok(shown.startsWith('Approve each and every') && shown.endsWith('(128)'), shown)
  assert.ok(isBarDestination(shown))
})
