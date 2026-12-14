// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { foreignLinks } from './model'

import type { StepInput } from './contract'

/** A card the Bot wrote after reading conversations of a project: check it, links first. */
export function ReadOverviewNotice({ steps }: { steps: StepInput[] }) {
  const links = foreignLinks(steps.map((step) => step.prompt).join('\n'))

  return (
    <div className="plugin-notice plugin-warning" role="note">
      <p>
        {t(
          'This request was put together after reading conversations of a project. Check the text.',
        )}
      </p>
      {links.length > 0 && (
        <>
          <p className="mt-2 font-medium">{t('Links outside GitHub in this request:')}</p>
          <ul className="mt-1 list-disc pl-5">
            {links.map((link) => (
              <li key={link}>
                <mark className="plugin-link-mark">{link}</mark>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
