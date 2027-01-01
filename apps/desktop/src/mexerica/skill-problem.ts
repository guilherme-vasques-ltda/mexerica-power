import { t } from '../i18n/index.ts'

export function skillPreviewTitle(name: string, refused: boolean): string {
  return refused && /^#[1-9]\d*$/u.test(name) ? `${t('Unavailable')} ${name}` : name
}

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
      return updating
        ? t(
            'The new version could not be checked. Check that its files are text. The installed version is unchanged.',
          )
        : t('This skill could not be checked and is unavailable. Check that its files are text.')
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
      return t('The skill pack changed or the review expired. Review it again.')
    case 'source_not_found':
      return t('The skill source was not found. Check the link and try again.')
    case 'source_unavailable':
      return t('The skill source is unavailable. Try again later.')
    case 'skill_edited':
      return t('The installed skill changed. Review it again before continuing.')
    case 'skill_change_waiting':
      return t(
        'A change to this skill is waiting for approval. An administrator decides on it before the update.',
      )
    case 'forbidden':
    case 'unauthorized':
      return t('You do not have permission to change these skills.')
    case 'skill_pack_busy':
      return t('These skills are being changed. Try again in a few minutes.')
    case undefined:
    default:
      return t('This skill could not be used. Check the source and try again.')
  }
}
