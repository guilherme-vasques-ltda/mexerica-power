import { t } from '../../i18n'

export function stepLabel(action: string) {
  switch (action) {
    case 'navigate':
    case 'open':
      return t('Open a web page')
    case 'look':
    case 'screenshot':
      return t('Read a web page|action')
    case 'act':
    case 'act_batch':
    case 'eval':
    case 'fill':
      return t('Interact with the page')
    case 'verify':
      return t('Check the result')
    case 'handoff':
    case 'show':
      return t('Open tab')
    case 'stop':
    case 'close':
      return t('Close tab')
    default:
      return null
  }
}
