import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ProposalCard } from './ProposalCard'

test('a handoff shows its full instructions, recipient and origin before approval', () => {
  const html = renderToStaticMarkup(
    <ProposalCard
      proposal={{
        id: 'p',
        kind: 'handoff',
        name: 'Agenda',
        role: 'Title\n\nFull request\nSecond line',
        createdAt: '',
        originSessionId: 'source',
      }}
      teamId="team"
      refresh={async () => {}}
      onOpenSession={() => {}}
    />,
  )

  expect(html).toContain('Pass to Agenda')
  expect(html).toContain('Title\n\nFull request\nSecond line')
  expect(html).toContain('whitespace-pre-wrap')
  expect(html).toContain('Open origin conversation')
  expect(html).toContain('Approve handoff')
})

test('a handoff without a preview cannot be approved', () => {
  const html = renderToStaticMarkup(
    <ProposalCard
      proposal={{ id: 'p', kind: 'handoff', name: 'Agenda', role: '', createdAt: '' }}
      teamId="team"
      refresh={async () => {}}
      onOpenSession={() => {}}
    />,
  )

  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Approve handoff/)
})
