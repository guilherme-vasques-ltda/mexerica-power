import { AMOUNT, TEXT_IN_SIGHT, actionFactsScript, targetScript } from './action-lock'

import type { BrowserAction } from '../shared/protocol'

/**
 * `clear`: the page got the input as it was checked. `blocked`: what it would reach, or the amounts
 * in sight, had changed or took too long to compare, so the page never felt it. `unseen`: it went
 * somewhere the guard cannot see. Only `clear` lets a step go on.
 */
export type GuardVerdict = 'clear' | 'blocked' | 'unseen'

const GUARD_MS = 5000

/** Reads the facts of an action and keeps them for the guard to compare with. */
export const readFactsScript = (action: BrowserAction): string => `(() => {
  const el = ${targetScript(action)};
  const facts = ${actionFactsScript(action)};
  globalThis.__mexericaRead = { el, facts: JSON.stringify(facts) };
  return facts;
})()`

/** Reads the text in sight and has the guard watch its amounts too. */
export const readTextScript = `(() => {
  const text = ${TEXT_IN_SIGHT};
  if (globalThis.__mexericaRead) globalThis.__mexericaRead.text = text;
  return text;
})()`

/**
 * The page can change between the last check and the input. This looks again inside the input's own
 * event, before the page's button gets it, and drops the event when it is not what was checked.
 * Unless `checked`, no lock read the page before, and it is compared with how it is now.
 */
export function guardScript(action: BrowserAction, checked: boolean): string {
  const typing = ['fill', 'type'].includes(action.kind)
  const types =
    action.kind === 'press'
      ? ['keydown', 'keypress', 'keyup']
      : ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'contextmenu']

  return `(() => {
    globalThis.__mexericaGuard?.end();
    ${checked ? '' : readFactsScript(action)};
    const read = globalThis.__mexericaRead;
    const amounts = (text) => JSON.stringify((text.match(new RegExp(${JSON.stringify(AMOUNT.source)}, 'gu')) ?? []).sort());
    const reaches = (hit) => hit === read.el || (hit instanceof Element && read.el instanceof Element && (read.el.contains(hit) || hit.contains(read.el) || hit.closest('label')?.control === read.el));
    const same = (event) =>
      Boolean(read) && (event.view !== window || reaches(event.target)) &&
      (${String(typing)} || (JSON.stringify(${actionFactsScript(action)}) === read.facts &&
        (read.text === undefined || amounts(${TEXT_IN_SIGHT}) === amounts(read.text))));
    const guard = { seen: false, blocked: false, over: false, until: Date.now() + ${GUARD_MS} };
    const check = (event) => {
      if (!event.isTrusted || guard.over) return;
      guard.seen = true;
      if (!guard.blocked && (Date.now() > guard.until || !same(event))) guard.blocked = true;
      if (guard.blocked) { event.preventDefault(); event.stopImmediatePropagation(); }
      else if (event.type === 'click' || event.type === 'auxclick') guard.over = true;
    };
    const views = [window];
    for (let el = read?.el; el?.matches?.('iframe,frame,object,embed'); ) {
      let inner = null;
      try { inner = el.contentDocument; } catch {}
      if (!inner) break;
      views.push(inner.defaultView);
      el = ${action.target && 'x' in action.target ? 'null' : 'inner.activeElement'};
    }
    const types = ${JSON.stringify(types)};
    for (const view of views) for (const type of types) view.addEventListener(type, check, true);
    const timer = setTimeout(() => guard.end(), ${GUARD_MS * 3});
    guard.end = () => {
      clearTimeout(timer);
      for (const view of views) for (const type of types) view.removeEventListener(type, check, true);
    };
    globalThis.__mexericaGuard = guard;
  })()`
}

/** Null when the page the guard was in is gone. */
export const verdictScript = `(() => {
  const guard = globalThis.__mexericaGuard;
  if (!guard) return null;
  if (guard.blocked || (!guard.over && Date.now() > guard.until)) return 'blocked';
  return guard.seen ? 'clear' : 'unseen';
})()`

export const endGuardScript =
  '(() => { globalThis.__mexericaGuard?.end(); delete globalThis.__mexericaGuard; delete globalThis.__mexericaRead; })()'
