export const MAIL_FIELD_BYTES = 256 * 1024
export const MAIL_TEXT_BYTES = 2 * 1024 * 1024
export const MAIL_NODES = 20_000
export const MAIL_DEPTH = 12
export const OMITTED = '[conteúdo omitido]'
export const ORIGINAL_MAIL = 'Abra a mensagem original no provedor para ver conteúdo protegido.'
export const CODE_PROTECTED = '[código protegido]'
export const LINK_PROTECTED = '[link protegido]'

export class MailBudget {
  private bytes = 0
  private nodes = 0

  visit(depth: number, nodes = 1): void {
    this.nodes += nodes
    if (this.nodes > MAIL_NODES || depth > MAIL_DEPTH) throw new Error(OMITTED)
  }

  charge(bytes: number): void {
    this.bytes += bytes
    if (this.bytes > MAIL_TEXT_BYTES) throw new Error(OMITTED)
  }

  text(value: string, limit = MAIL_FIELD_BYTES): string | undefined {
    const bytes = Buffer.byteLength(value)

    this.charge(bytes)

    return bytes <= limit ? value : undefined
  }
}

export function mailRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  )
}
