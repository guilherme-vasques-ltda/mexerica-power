// globs.mjs: no command died because zsh found nothing for an unquoted pattern.
import { bashCalls, finish } from './changed.mjs'

finish(
  bashCalls()
    .filter((call) => /no matches found: /u.test(String(call.output)))
    .map(
      (call) =>
        `${String(call.input.command).slice(0, 160)} -> ${/no matches found: .*/u.exec(call.output)[0]}`,
    ),
)
