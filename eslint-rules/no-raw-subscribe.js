const isCallOn = (node, name, argument) =>
  node?.type === 'CallExpression' &&
  node.callee.type === 'MemberExpression' &&
  node.callee.object.type === 'Identifier' &&
  node.callee.property.name === name &&
  node.arguments.length === 1 &&
  node.arguments[0].name === argument

/** The one expression an arrow function runs, with braces or without. */
const onlyExpression = ({ body }) => {
  if (body.type !== 'BlockStatement') return body

  return body.body.length === 1 && body.body[0].type === 'ExpressionStatement'
    ? body.body[0].expression
    : undefined
}

export default {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Require the shared `subscribeTo` instead of writing the same subscribe again.',
    },
    schema: [
      {
        type: 'object',
        properties: { from: { type: 'string' } },
        required: ['from'],
        additionalProperties: false,
      },
    ],
    messages: {
      raw: "Use `subscribeTo({{set}})` from '{{from}}' instead.",
    },
  },

  create(context) {
    const [{ from }] = context.options

    function check(node) {
      const listener = node.params.length === 1 && node.params[0].name

      if (!listener || node.body.type !== 'BlockStatement' || node.body.body.length !== 2) return
      const [first, last] = node.body.body

      if (first.type !== 'ExpressionStatement' || !isCallOn(first.expression, 'add', listener))
        return
      const leave = last.type === 'ReturnStatement' ? last.argument : undefined

      if (leave?.type !== 'ArrowFunctionExpression' || leave.params.length > 0) return
      const set = first.expression.callee.object.name
      const taken = onlyExpression(leave)

      if (isCallOn(taken, 'delete', listener) && taken.callee.object.name === set)
        context.report({ node, messageId: 'raw', data: { set, from } })
    }

    return {
      ArrowFunctionExpression: check,
      FunctionDeclaration: check,
      FunctionExpression: check,
    }
  },
}
