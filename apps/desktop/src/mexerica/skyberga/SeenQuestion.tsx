// What the bar asks about a place with no name: whether its picture may go, or whether to press it.
import { Fragment } from 'react'

import { sky } from './copy.ts'

import type { BarEnding } from '../../../../../packages/skyberga/src/bar.ts'
import type { SeenKind } from './seen-words.ts'

const small = 'text-[12px] leading-4 text-secondary'

function PictureText({ app, service }: { app: string; service: string }) {
  const names: Record<string, string> = { '{app}': app, '{service}': service }

  return (
    <>
      <p className="break-words text-[13px] leading-[18px] text-secondary">
        {sky(
          'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.',
        )
          .split(/(\{app\}|\{service\})/u)
          .map((part, at) => (
            <Fragment key={at}>
              {names[part] ? <bdi className="font-semibold text-main">{names[part]}</bdi> : part}
            </Fragment>
          ))}
      </p>
      <p className={small}>
        {sky('The AI program on your computer may keep the picture in its own history.')}{' '}
        {sky('I will not ask again for this service. You can change it in Settings › Skyberga.')}
      </p>
    </>
  )
}

export function SeenQuestion({ ending, kind }: { ending: BarEnding; kind: SeenKind }) {
  const { to, service, crop } = ending

  if (kind === 'picture') return <PictureText app={to ?? ''} service={service ?? ''} />

  return (
    <>
      <div
        data-bar-crop
        className="relative my-1 overflow-hidden rounded-lg border border-line-control"
      >
        <img
          src={crop}
          alt={sky('Where the click goes')}
          draggable={false}
          className="block w-full"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-action-primary"
        />
      </div>
      <p className={small}>
        {sky(
          kind === 'press'
            ? 'It may send, pay or delete. Check it first.'
            : 'This page is almost all a drawing, and I cannot read what is in it. Check it first.',
        )}
      </p>
    </>
  )
}
