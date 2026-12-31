// Documents about sub-issues. Linear orders a connection only by date, so the manual order of
// sub-issues is read as keys first and sorted here.
export const CHILD_KEYS_QUERY = `
  query ProjectIssuesChildKeys($id: String!, $children: IssueFilter, $after: String) {
    organization { id }
    issue(id: $id) {
      children(first: 250, after: $after, filter: $children) {
        nodes { id subIssueSortOrder }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const PARENT_CHAIN_LEVELS = 10

const chain = (levels: number): string => (levels === 0 ? '' : `parent { id ${chain(levels - 1)} }`)

export const PARENT_CHAIN_QUERY = `
  query ProjectIssuesParentChain($id: String!) {
    organization { id }
    issue(id: $id) { id ${chain(PARENT_CHAIN_LEVELS)} }
  }
`
