const isNamed = (node, name) => node.type === 'Identifier' && node.name === name

/** Which part of the guard `node` checks about `name`, or null when it checks something else. */
function partOf(node, name) {
  if (node.type === 'BinaryExpression') {
    const { left, operator, right } = node

    if (
      operator === '===' &&
      left.type === 'UnaryExpression' &&
      left.operator === 'typeof' &&
      isNamed(left.argument, name) &&
      right.value === 'object'
    )
      return 'object'
    if (
      operator === '!==' &&
      isNamed(left, name) &&
      right.type === 'Literal' &&
      right.raw === 'null'
    )
      return 'not null'
  }
  if (node.type !== 'UnaryExpression' || node.operator !== '!') return null
  const call = node.argument

  return call.type === 'CallExpression' &&
    call.callee.type === 'MemberExpression' &&
    isNamed(call.callee.object, 'Array') &&
    isNamed(call.callee.property, 'isArray') &&
    call.arguments.length === 1 &&
    isNamed(call.arguments[0], name)
    ? 'not an array'
    : null
}

const operands = (node) =>
  node.type === 'LogicalExpression' && node.operator === '&&'
    ? [...operands(node.left), ...operands(node.right)]
    : [node]

/** What the function gives back, when that is all it does. */
function returned(fn) {
  if (fn.body.type !== 'BlockStatement') return fn.body
  const [only, ...rest] = fn.body.body

  return rest.length === 0 && only?.type === 'ReturnStatement' ? only.argument : null
}

export default {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Require the shared `isRecord` instead of another copy of the same check.',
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
      copied: "This is a copy of `isRecord`. Import it from '{{from}}' instead.",
    },
  },

  create(context) {
    const [{ from }] = context.options

    const check = (node) => {
      const [param, ...others] = node.params
      const result = returned(node)

      if (!result || others.length > 0 || param?.type !== 'Identifier') return
      const parts = operands(result).map((part) => partOf(part, param.name))

      if (parts.length === 3 && new Set(parts).size === 3 && !parts.includes(null))
        context.report({ node, messageId: 'copied', data: { from } })
    }

    return {
      ArrowFunctionExpression: check,
      FunctionDeclaration: check,
      FunctionExpression: check,
    }
  },
}
