import { NO_NEWS_TOOL } from './tool-name'

/** Leads a turn that may end quietly, in the automation's own conversation or in a Bot's chat. */
export function newsOnlyRole(): string {
  return [
    '<nuphos_news_only>',
    '- The owner set this automation to tell them only when there is news. Compare what you find with what earlier runs already reported.',
    `- Nothing new: call ${NO_NEWS_TOOL} once with a one-line reason, then end the turn. Write no summary, repeat nothing an earlier run reported, and post nothing in a chat.`,
    `- Something new, something the owner must decide, an error, or something you could not check: report it as usual and do not call ${NO_NEWS_TOOL}. When in doubt, report.`,
    '</nuphos_news_only>',
  ].join('\n')
}
