import { t } from '../../i18n'

import type { SkillNote } from '../../../shared/mexerica/skill-verdict.ts'

/** Where each finding is: the file, the line and what is written there. */
export function Places({ id, notes }: { id?: string; notes: readonly SkillNote[] }) {
  return (
    <ul id={id} className="mt-3 flex flex-col gap-2">
      {notes.map(({ code, path, line, text }) => (
        <li
          key={`${code} ${path} ${String(line)}`}
          className="rounded-md bg-surface-sheet px-2.5 py-2"
        >
          <div className="text-[12px] text-secondary">
            {line
              ? t('{file}, line {line}', { file: path, line: String(line) })
              : t('In {file}', { file: path })}
          </div>
          {text && (
            <pre
              dir="ltr"
              className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] text-main"
            >
              {text}
            </pre>
          )}
        </li>
      ))}
    </ul>
  )
}
