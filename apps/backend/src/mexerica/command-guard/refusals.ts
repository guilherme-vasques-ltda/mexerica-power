// What the agent is told when a call is refused without a card: the card could not show
// the person exactly what would run.

/** The longest command a card shows whole; the person approves exactly what they read. */
export const SHOWN_COMMAND_CHARS = 1000

export const TOO_LONG = (length: number) =>
  `Not run: the command is too long to show for approval (${String(length)} characters, at most ${String(SHOWN_COMMAND_CHARS)}). Split it into shorter commands, each shown whole; do not wrap it in another command.`

export const UNFINISHED_WRITE =
  'Not run: this terminal write leaves a command open (an open quote, block or here-document, or a trailing backslash or operator), so what runs would depend on a later write. Send the whole command in one write.'

export const CONTROL_KEYS =
  'Not run: this terminal write has control keys (arrows, backspace, tab, escape or Ctrl combinations) that edit or recall the line, so what would run cannot be shown. Send the command as plain text, and use action=interrupt to stop a running command.'
