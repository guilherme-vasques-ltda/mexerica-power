import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses a native Linear tool, in the app's language. */
export function linearToolLabel(tool: string): string | null {
  switch (tool) {
    case 'linear_accounts':
      return t('See Linear accounts')
    case 'linear_search_issues':
      return t('Search Linear issues')
    case 'linear_get_issue':
      return t('Read a Linear issue')
    case 'linear_list_comments':
      return t('Read Linear comments')
    case 'linear_my_issues':
      return t('See my Linear issues')
    case 'linear_team_context':
      return t('Read Linear team')
    case 'linear_list_projects':
      return t('List Linear projects')
    case 'linear_get_project':
      return t('Read a Linear project')
    case 'linear_list_cycles':
      return t('List Linear cycles')
    case 'linear_create_issue':
      return t('Create a Linear issue')
    case 'linear_create_label':
      return t('Create a Linear label')
    case 'linear_project_update':
      return t('Post a Linear project update')
    case 'linear_comment':
      return t('Comment on a Linear issue')
    case 'linear_update_issue':
      return t('Change a Linear issue')
    case 'linear_set_status':
      return t('Change Linear issue status')
    case 'linear_set_labels':
      return t('Change Linear issue labels')
    case 'linear_set_cycle_project':
      return t('Move Linear issue')
    case 'linear_link_pr':
      return t('Link a pull request to Linear')
    case 'linear_relate_issues':
      return t('Relate Linear issues')
    case 'linear_link_conversation':
      return t('Link Linear issue to conversation')
    default:
      return null
  }
}
