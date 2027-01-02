const DUPLICATE_KEY = 11000

export default {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require the shared `isDuplicateKey` instead of reading the database error number by hand.',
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
      raw: "Ask `isDuplicateKey` from '{{from}}' instead of reading the error number here.",
    },
  },

  create(context) {
    const [{ from }] = context.options

    return {
      Literal(node) {
        const compared = node.parent.type === 'BinaryExpression'
        const named = node.parent.type === 'VariableDeclarator'

        if (node.value === DUPLICATE_KEY && (compared || named))
          context.report({ node, messageId: 'raw', data: { from } })
      },
    }
  },
}
