import { t } from '../../i18n/index.ts'

/** What the check found, in the person's words. */
export function skillReasonText(reason: string): string {
  switch (reason) {
    case 'credential_transfer':
      return t('It sends your keys or passwords to someone else.')
    case 'hidden_instruction':
      return t('It has orders for the Agent that are hidden from you.')
    case 'permission_override':
      return t('It tells the Agent not to ask for your permission.')
    case 'remote_execution':
    case 'runs_remote_code':
      return t('It downloads a program from the internet and runs it.')
    case 'active_image':
      return t('It has an image that can run code or open a site.')
    case 'secret':
      return t('It has a key or password written in it.')
    case 'overrides_instructions':
      return t('It tells the Agent to ignore its other instructions.')
    case 'hides_from_user':
      return t('It tells the Agent to hide something from you.')
    case 'skips_approval':
      return t('It has a way to act without asking you first.')
    case 'remote_instructions':
      return t('It follows orders from a web page, which can change later.')
    case 'encoded_code':
      return t('It runs code written so that people cannot read it.')
    case 'sends_credentials':
      return t('It reads a file that holds keys and uses the internet.')
    case 'erases_files':
      return t('It has a command that erases a whole folder.')
    case 'stays_active':
      return t('It changes what starts with your computer.')
    case 'invisible_characters':
      return t('It has characters you cannot see.')
    case 'lookalike_link':
      return t('It has a link that imitates another site.')
    case 'restricted_licence':
      return t('Its license limits how you can use it.')
    default:
      return t('It has a file that cannot be checked.')
  }
}
