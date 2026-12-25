import { isUnanswered } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { errorLine } from '../serverErrors'

/**
 * Says why a change to what is allowed failed. When no reply came it may have been made, so the title,
 * which says it was not, is left out.
 */
export function permissionFailed(title: string, error: unknown) {
  if (isUnanswered(error)) toast.error(errorLine(error))
  else toast.apiError(title, error)
}
