import { t } from '../../i18n'

/** Who needs which key, in one sentence. */
export const secretTitle = (key: string, name?: string) =>
  name
    ? t('{name} needs a key or password: {key}', { name, key })
    : t('A key or password is needed: {key}', { key })
