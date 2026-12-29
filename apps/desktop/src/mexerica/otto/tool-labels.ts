import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses an Otto tool, in the app's language. */
export function ottoToolLabel(tool: string): string | null {
  switch (tool) {
    case 'otto_accounts':
      return t('See your Otto accounts')
    case 'otto_create_post':
      return t('Write post with Otto')
    case 'otto_edit_post':
      return t('Adjust post with Otto')
    case 'otto_drafts':
      return t('See Otto drafts')
    case 'otto_delete_draft':
      return t('Delete Otto draft')
    case 'otto_calendar':
      return t('See posting calendar')
    case 'otto_suggest_times':
      return t('Suggest posting times')
    case 'otto_radar':
      return t('See post radar')
    case 'otto_schedule':
      return t('Schedule post')
    case 'otto_unschedule':
      return t('Unschedule post')
    case 'otto_publish_now':
      return t('Publish post')
    default:
      return null
  }
}

/** A post the person approves on a card: the card opens with the whole post in view. */
export const ottoApprovalShowsPost = (toolName: string) =>
  /(?:^|__|: )otto_(?:publish_now|schedule)$/u.test(toolName)

const isText = (value: unknown) => typeof value === 'string'
const POST_FIELDS: Record<string, (value: unknown) => boolean> = {
  postId: isText,
  accountId: isText,
  account: isText,
  network: (value) => value === 'x' || value === 'linkedin' || value === 'threads',
  items: (value) => Array.isArray(value) && value.every(isText),
  linkedinPage: (value) => value === null || isText(value),
  at: isText,
}

/** Whether the post as drawn says all of the input; another connector's tool may share the name. */
export const ottoPostSaysAll = (input: unknown) =>
  typeof input === 'object' &&
  input !== null &&
  Object.entries(input).every(([key, value]) => POST_FIELDS[key]?.(value))
