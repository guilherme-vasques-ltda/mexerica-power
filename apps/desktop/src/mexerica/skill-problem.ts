import { t } from '../i18n/index.ts'

export function skillProblemText(code: string | undefined, updating = false): string {
  switch (code) {
    case 'scan_blocked':
    case 'scan_review':
    case 'secret':
      if (updating)
        return t(
          'The new version did not pass the check. The installed version is still available.',
        )

      return code === 'scan_review'
        ? t('This skill needs changes. Fix it at the source and try again.')
        : t('This skill did not pass the check. Fix it at the source and try again.')
    case 'scan_incomplete':
      return t('This skill could not be checked. Try again later.')
    case 'exists':
    case 'skill_exists':
      return t('A skill with this name already exists.')
    case 'invalid_name':
    case 'reserved_name':
    case 'reserved_skill_name':
      return t("This skill's name can't be used.")
    case 'malformed':
    case 'unsafe_path':
      return t("This skill's files can't be read safely.")
    case 'too_many_files':
    case 'too_large':
    case 'skill_upload_too_large':
      return t('This is too large to install.')
    case 'skill_pack_unknown_commit':
    case 'skill_pack_review_required':
    case 'source_changed':
    case 'skill_edited':
      return t('The skill pack changed or the review expired. Review it again.')
    case 'skill_pack_busy':
      return t('These skills are being changed. Try again in a few minutes.')
    case undefined:
    default:
      return t('This skill could not be used. Check the source and try again.')
  }
}
