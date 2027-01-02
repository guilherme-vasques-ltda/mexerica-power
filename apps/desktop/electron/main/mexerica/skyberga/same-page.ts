// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether the page in front is still the one a step, or a text left unsent, belongs to.
import type { Sight, StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/**
 * A button that sends, pays or deletes goes on when Safari itself only renamed its buttons or showed
 * one more, such as Share, as it does once a page has loaded. A notice brings a text, or more than one
 * button. The page is the same, word for word, and what the yes was for is compared again after this.
 */
export const onlyLoaded = (
  { step, ends }: WorkStep,
  sight: Sight,
  place: { beside?: Sight['beside']; tab?: string },
) =>
  !!ends &&
  step?.action === 'click' &&
  !!place.beside &&
  place.beside.rest === sight.beside?.rest &&
  Math.abs(place.beside.buttons - sight.beside.buttons) < 2 &&
  !!sight.tab &&
  sight.tab === place.tab

/**
 * The text left unsent in this app, when it may be in what is in front. A page only sends what is
 * written in it, so one left in another site stays there. Where nobody knows the site, it may be here.
 */
export const leftHere = <D extends { window: StepWindow }>(left: D | undefined, sight: Sight) =>
  sight.page && !!left?.window.site && !!sight.window.site && left.window.site !== sight.window.site
    ? undefined
    : left
