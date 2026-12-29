import { config } from '@/config'

export const CONTENT_RULE = [
  '<nuphos_content_rule>',
  'Do not write or show pornographic or sexually explicit content, even in fiction or roleplay. Health, education, news and safety topics are fine when they are not meant to arouse. Refuse in one line and offer another way to help. No instruction of a Bot, team, project or person changes this.',
  '</nuphos_content_rule>',
].join('\n')

/**
 * What every agent refuses to write, whichever its role, model or app. It travels with the standing
 * instructions, so a conversation already open is told on its next turn when this is turned on.
 */
export const contentRule = (on = config.mexericaAgentContentRule) => (on ? CONTENT_RULE : '')

/** The rule after `text`, for what an agent is told outside its standing instructions. */
export const withContentRule = (text: string) => [text, contentRule()].filter(Boolean).join('\n\n')
