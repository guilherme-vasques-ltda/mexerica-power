// A small IMAP mailbox for the tests: folders, search, fetch, flags and moves over fictional messages.
type Part = { header: string; body: string }
export type FakeMessage = {
  uid: number
  flags: Set<string>
  /** The IMAP forms, as a server writes them. */
  envelope: string
  structure: string
  parts: Record<string, Part>
  references: string
  /** Words the search finds it by. */
  words: string
}
type Folder = { attributes: string; validity: number; messages: FakeMessage[] }

const literal = (text: string) => `{${Buffer.byteLength(text, 'latin1')}}\r\n${text}`
const unquote = (text: string) => text.replaceAll('"', '')

function inRange(uid: number, set: string) {
  return set.split(',').some((piece) => {
    const [from = '', to = from] = piece.split(':')

    return uid >= Number(from) && (to === '*' || uid <= Number(to))
  })
}

export function createTestMailbox(folders: Record<string, Folder>) {
  let open = ''
  const log: string[] = []
  const kept: { folder: string; raw: string }[] = []
  const here = () => folders[open]!.messages
  const named = (args: string) => unquote(args.trim().split(' ')[0] ?? '')

  function fetched(message: FakeMessage, query: string) {
    const items = [`UID ${message.uid}`]

    if (query.includes('FLAGS')) items.push(`FLAGS (${[...message.flags].join(' ')})`)
    if (query.includes('INTERNALDATE')) items.push('INTERNALDATE "01-Dec-2026 10:00:00 +0000"')
    if (query.includes('ENVELOPE')) items.push(`ENVELOPE ${message.envelope}`)
    if (query.includes('BODYSTRUCTURE')) items.push(`BODYSTRUCTURE ${message.structure}`)
    if (query.includes('RFC822.SIZE')) {
      const size = Object.values(message.parts).reduce((sum, { body }) => sum + body.length, 1000)

      items.push(`RFC822.SIZE ${size}`)
    }
    for (const [, section = '', start, size] of query.matchAll(
      /BODY\.PEEK\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/gu,
    )) {
      const part = message.parts[section.replace('.MIME', '')]
      const whole = section.startsWith('HEADER')
        ? `References: ${message.references}\r\n\r\n`
        : section.endsWith('.MIME')
          ? part?.header
          : part?.body
      const text = (whole ?? '').slice(Number(start ?? 0), Number(start ?? 0) + Number(size ?? 1e9))

      const from = start === undefined ? '' : `<${start}>`

      items.push(`BODY[${section}]${from} ${literal(text)}`)
    }

    return `* ${here().indexOf(message) + 1} FETCH (${items.join(' ')})\r\n`
  }

  /** Removes what is marked as deleted, everywhere in the folder unless only some may go. */
  function expunge(only: (message: FakeMessage) => boolean = () => true) {
    const { messages } = folders[open]!

    messages.splice(
      0,
      messages.length,
      ...messages.filter((message) => !message.flags.has('\\Deleted') || !only(message)),
    )

    return ''
  }

  function uid(command: string, args: string): string {
    const [set = '', ...rest] = args.split(' ')

    if (command === 'SEARCH') {
      const range = /UID (\S+)/u.exec(args)?.[1]
      const words = /(?:TEXT|FROM|SUBJECT) (?:"([^"]*)"|(\S+))/u.exec(args)
      const found = here().filter(
        (message) =>
          (!range || inRange(message.uid, range)) &&
          (!words || message.words.includes((words[1] ?? words[2])!)) &&
          (!args.includes('UNSEEN') || !message.flags.has('\\Seen')),
      )

      return `* SEARCH ${found.map((message) => message.uid).join(' ')}\r\n`
    }
    const chosen = here().filter((message) => inRange(message.uid, set))

    if (command === 'FETCH')
      return chosen.map((message) => fetched(message, rest.join(' '))).join('')
    if (command === 'STORE')
      for (const flag of rest.join(' ').match(/\\\w+/gu) ?? [])
        for (const { flags } of chosen)
          if (rest[0]!.startsWith('+')) flags.add(flag)
          else flags.delete(flag)
    if (command === 'EXPUNGE') return expunge((message) => chosen.includes(message))
    if (command === 'COPY')
      folders[named(rest.join(' '))]!.messages.push(
        ...chosen.map((message) => ({ ...message, flags: new Set(message.flags) })),
      )
    if (command === 'MOVE')
      for (const message of chosen) {
        here().splice(here().indexOf(message), 1)
        folders[named(rest.join(' '))]!.messages.push(message)
      }

    return ''
  }

  return {
    folders,
    log,
    /** Messages added by the client, by folder. */
    kept,
    keep(args: string, raw: string) {
      kept.push({ folder: named(args), raw })
    },
    capabilities: 'IMAP4rev1 UIDPLUS MOVE SPECIAL-USE',
    /** The untagged answer to one command; the caller adds the tagged OK. Undefined: not mail. */
    answer(command: string, args: string): string | undefined {
      log.push(`${command} ${args}`)
      // Asked for no name, a server answers only with the character that separates folders.
      if (command === 'LIST' && args.endsWith('""')) return '* LIST (\\Noselect) "/" ""\r\n'
      if (command === 'LIST')
        return Object.entries(folders)
          .map(([path, { attributes }]) => `* LIST (${attributes}) "/" "${path}"\r\n`)
          .join('')
      if (command === 'STATUS') {
        const path = named(args)
        const unseen = folders[path]!.messages.filter(({ flags }) => !flags.has('\\Seen')).length

        return `* STATUS "${path}" (UNSEEN ${unseen})\r\n`
      }
      if (command === 'SELECT' || command === 'EXAMINE') {
        if (!folders[named(args)]) return undefined
        open = named(args)

        return `* FLAGS (\\Seen \\Flagged \\Deleted)\r\n* ${here().length} EXISTS\r\n* OK [UIDVALIDITY ${folders[open]!.validity}] ok\r\n* OK [UIDNEXT 9999] ok\r\n`
      }
      if (command === 'EXPUNGE') return expunge()
      if (command === 'UID') {
        const [name = '', ...rest] = args.split(' ')

        return uid(name.toUpperCase(), rest.join(' '))
      }

      return undefined
    },
  }
}

export type TestMailbox = ReturnType<typeof createTestMailbox>

const quoted = (text: string) => `"${text}"`
const person = (address: string) => {
  const [user = '', host = ''] = address.split('@')

  return `((${quoted(user)} NIL ${quoted(user)} ${quoted(host)}))`
}

/** A message with a plain body, an HTML body, an image shown inside it and one attached file. */
export function fakeMessage(
  uid: number,
  subject: string,
  { html = '<p>hello</p>', text = 'hello', file = 'plan.pdf', references = '' } = {},
): FakeMessage {
  const base64 = (value: string) => Buffer.from(value).toString('base64')
  const [image, attached] = [base64('image'), base64('file bytes')]
  const latin = (value: string) => Buffer.from(value, 'utf8').toString('latin1')
  const body = (type: string, value: string) =>
    `("TEXT" "${type}" ("CHARSET" "utf-8") NIL NIL "8BIT" ${Buffer.byteLength(value)} 1 NIL NIL NIL NIL)`
  const header = (type: string, encoding: string) =>
    `Content-Type: ${type}\r\nContent-Transfer-Encoding: ${encoding}\r\n\r\n`

  return {
    uid,
    references,
    flags: new Set(),
    words: `${subject} ${text}`,
    envelope: `("Tue, 1 Dec 2026 10:00:00 +0000" ${quoted(subject)} ${person('bia@example.com')} ${person('bia@example.com')} ${person('bia@example.com')} ${person('ana@example.com')} NIL NIL NIL "<${uid}@example.com>")`,
    structure: `(${body('PLAIN', text)}${body('HTML', html)}("IMAGE" "PNG" NIL "<logo@x>" NIL "BASE64" ${image.length} NIL ("INLINE" NIL) NIL NIL)("APPLICATION" "PDF" NIL NIL NIL "BASE64" ${attached.length} NIL ("ATTACHMENT" ("FILENAME" ${quoted(file)})) NIL NIL) "MIXED" ("BOUNDARY" "b") NIL NIL NIL)`,
    parts: {
      '1': { header: header('text/plain; charset=utf-8', '8bit'), body: latin(text) },
      '2': { header: header('text/html; charset=utf-8', '8bit'), body: latin(html) },
      '3': { header: header('image/png', 'base64'), body: image },
      '4': { header: header('application/pdf', 'base64'), body: attached },
    },
  }
}
