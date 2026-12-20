// Read-only, paginated meeting discovery and transcript tools for external agents over MCP.
// Person tokens only (task/agent and Bot tokens cannot read transcripts). Every response is
// bounded so large transcripts never flood context.
export const MEETING_TOOLS = [
  {
    name: 'nuphos_list_meetings',
    description:
      'List recorded meetings owned by the signed-in person in one team, newest first (metadata only, no transcript text). ' +
      'Person tokens only; read-only. Call nuphos_get_meeting before paging nuphos_get_meeting_transcript. Follow next_cursor to fetch more.',
    inputSchema: {
      type: 'object',
      properties: {
        team_id: { type: 'string', description: 'The team to search. See nuphos_list_teams.' },
        query: {
          type: 'string',
          maxLength: 120,
          description: 'Optional case-insensitive fragment to match bot name or platform.',
        },
        cursor: { type: 'string', description: 'The next_cursor from the previous page.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
      required: ['team_id'],
    },
  },
  {
    name: 'nuphos_get_meeting',
    description:
      'Return metadata for one recorded meeting owned by the signed-in person: bot name, platform, timestamps, ' +
      'status, speakers, and segment count. Does not return transcript text. Person tokens only; read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        team_id: { type: 'string', description: 'The team containing the meeting.' },
        meeting_id: {
          type: 'string',
          description: 'The meeting_id returned by nuphos_list_meetings.',
        },
      },
      required: ['team_id', 'meeting_id'],
    },
  },
  {
    name: 'nuphos_get_meeting_transcript',
    description:
      'Read one bounded page of transcript segments from a meeting owned by the signed-in person. ' +
      'Use offset and next_offset to step through long meetings only as far as needed. Person tokens only; read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        team_id: { type: 'string', description: 'The team containing the meeting.' },
        meeting_id: {
          type: 'string',
          description: 'The meeting_id returned by nuphos_list_meetings.',
        },
        offset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 100 },
      },
      required: ['team_id', 'meeting_id'],
    },
  },
] as const
