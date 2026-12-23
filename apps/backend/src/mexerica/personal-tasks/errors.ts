import { AppError } from '@/lib/errors'

export function notFound(): never {
  throw new AppError(404, 'not_found', 'Not found')
}

export function conflict(): never {
  throw new AppError(
    409,
    'personal_tasks_conflict',
    'This entry has changed. Reload and try again.',
  )
}

export function capacity(): never {
  throw new AppError(
    409,
    'personal_tasks_capacity',
    'The personal tasks pilot limit has been reached.',
  )
}
