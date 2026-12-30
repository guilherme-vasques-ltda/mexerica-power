// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, spyOn, test } from 'bun:test'

import * as instructions from '@/lib/instructions/prompt'
import * as projects from '@/mexerica/projects/prompt'

import * as backgroundWork from './background-work'
import { promptLead } from './prompt-lead'
import * as retracted from './retracted-notice'

import type { PromptTurnArgs } from './prompt-turn-args'
import type { TeamSession } from './team-openab-runtime'

test('a failed decision read asks for verification without carrying private details into the prompt', async () => {
  const read = spyOn(projects, 'projectDecisionContext')
    .mockResolvedValue('')
    .mockRejectedValueOnce(new Error('Private project and budget text'))
  const update = spyOn(instructions, 'instructionsUpdate').mockResolvedValue({
    text: '',
    given: async () => {},
  })
  const retract = spyOn(retracted, 'retractedPrompt').mockResolvedValue('')
  const work = spyOn(backgroundWork, 'backgroundWorkPrompt').mockResolvedValue('Ordinary prompt')
  const session = { endpoint: { provider: 'codex' } } as TeamSession
  const args = {
    teamId: 'team',
    userId: 'owner',
    conversationId: 'conversation',
    conversationOwnerUserId: 'owner',
    turnOrigin: 'user',
    turnHuman: true,
  } as PromptTurnArgs

  try {
    const failed = await promptLead(session, args, false, false)

    expect(failed.lead).toContain('If earlier messages or summaries include a saved decision')
    expect(failed.lead).toContain('verify its current version at an authorized source')
    expect(failed.lead).not.toContain('project')
    expect(failed.lead).not.toContain('budget')
    expect((await promptLead(session, args, false, false)).lead).toBe('Ordinary prompt')
    expect(read).toHaveBeenCalledTimes(2)
    expect((await promptLead(session, { ...args, turnHuman: false }, false, false)).lead).toBe(
      'Ordinary prompt',
    )
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    for (const spy of [read, update, retract, work]) spy.mockRestore()
  }
})
