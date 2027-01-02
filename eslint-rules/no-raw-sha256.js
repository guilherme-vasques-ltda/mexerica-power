const isCallOf = (node, name) =>
  node.type === 'CallExpression' &&
  node.callee.type === 'MemberExpression' &&
  node.callee.property.name === name &&
  node.arguments.length === 1

export default {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Require the shared `sha256Hex` instead of writing the same three calls again.',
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
      raw: "Call `sha256Hex` from '{{from}}' instead.",
    },
  },

  create(context) {
    const [{ from }] = context.options

    return {
      CallExpression(node) {
        if (!isCallOf(node, 'digest') || node.arguments[0].value !== 'hex') return
        const update = node.callee.object

        if (!isCallOf(update, 'update')) return
        const hash = update.callee.object

        if (
          hash.type === 'CallExpression' &&
          hash.callee.name === 'createHash' &&
          hash.arguments[0]?.value === 'sha256'
        )
          context.report({ node, messageId: 'raw', data: { from } })
      },
    }
  },
}
