// Results of the real personal-area tools for the sample chat, fictional data (MEPO-487).
export const toolResults = [
  {
    name: 'personal_person_create',
    output: {
      created: {
        area: 'people',
        id: 'eb0ccebd-725a-496d-acee-f899a14b7093',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        undo: {
          id: 'eb0ccebd-725a-496d-acee-f899a14b7093',
          rev: 1,
        },
      },
    },
  },
  {
    name: 'personal_note_create',
    output: {
      created: {
        area: 'notes',
        id: 'c6dadc97-7bd0-4d7f-b804-90139a30ef98',
        title: 'Reunião Padaria Trigo Bom (19/12)',
        open: '/teams/pomar/notes',
        undo: {
          id: 'c6dadc97-7bd0-4d7f-b804-90139a30ef98',
          rev: 1,
        },
      },
    },
  },
  {
    name: 'personal_person_update',
    output: {
      updated: {
        area: 'people',
        id: 'eb0ccebd-725a-496d-acee-f899a14b7093',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        undo: {
          id: 'eb0ccebd-725a-496d-acee-f899a14b7093',
          rev: 2,
          fields: {
            name: 'Ana Souza',
            relation: 'Cliente',
            notes: '',
            contact: 'ana@trigobom.com.br · (11) 91234-5678',
            dates: [],
            routines: [],
            log: [
              {
                id: '0d59296a-f454-401d-b5ac-ad5b73415313',
                at: '2026-12-19T16:04:21.501Z',
                text: 'Padaria Trigo Bom: fechou 200 pães de fermentação natural por semana a partir de 06/01, entrega às terças',
                sessionId: 'conversa-demo',
              },
            ],
          },
        },
      },
    },
  },
] as const
