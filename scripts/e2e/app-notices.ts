// Mexerica: the notices in the corner of the window, as the person sees them.
import { until } from './wikis-app-open.ts'

import type { Page } from 'playwright-core'

/** A notice may never lie over the message box, where it would cover Send. */
export const noticesClear = (page: Page) =>
  until(
    'the notices to leave the message box clear',
    () =>
      page.evaluate(() => {
        const boxes = (all: string) =>
          [...document.querySelectorAll(all)]
            .map((one) => one.getBoundingClientRect())
            .filter(({ width, height }) => width > 0 && height > 0)
        const notices = boxes('[role="dialog"][data-type], [role="alertdialog"][data-type]')

        return boxes('.composer-surface').every((box) =>
          notices.every(
            (one) =>
              one.right <= box.left ||
              one.left >= box.right ||
              one.bottom <= box.top ||
              one.top >= box.bottom,
          ),
        )
      }),
    5_000,
  )

/** Closes what is there, as a person does before reaching what is under it. */
export async function closeNotices(page: Page) {
  const closes = page.locator('button[aria-label="Dismiss"]:visible')

  for (const close of await closes.all()) await close.click({ timeout: 2_000 }).catch(() => {})
}
