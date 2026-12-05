import { describe, expect, test } from 'bun:test'

import { issueOperatorSignInCode } from './operator-sign-in-code'

describe('the sign-in code an operator issues', () => {
  test('is refused for a temporary address, and none is stored', async () => {
    const issued: string[] = []
    const issue = async (email: string) => {
      issued.push(email)

      return '123456'
    }

    await expect(issueOperatorSignInCode('ana@mailinator.com', issue)).rejects.toMatchObject({
      status: 400,
      code: 'disposable_email_not_allowed',
    })
    expect(issued).toEqual([])
  })

  test('is still issued for a personal or company address', async () => {
    for (const email of ['ana@gmail.com', 'ana@empresa.com.br']) {
      expect(await issueOperatorSignInCode(email, async () => '123456')).toBe('123456')
    }
  })
})
