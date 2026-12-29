import { DirectionProvider } from '@base-ui/react/direction-provider'

import { AppSelect } from '../../components/ui/select'
import { isRtlLocale, locale, t } from '../../i18n'

import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<typeof AppSelect>, 'ariaLabel' | 'placeholder'>

export function TodoistProjectSelect(props: Props) {
  return (
    <DirectionProvider direction={isRtlLocale(locale) ? 'rtl' : 'ltr'}>
      <AppSelect {...props} ariaLabel={t('Todoist project')} placeholder={t('Choose a project')} />
    </DirectionProvider>
  )
}
