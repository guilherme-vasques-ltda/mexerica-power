// Results of the real personal-area tools for the sample chat, fictional data (MEPO-487).
export const toolResults = [
  {
    name: 'personal_person_create',
    output: {
      created: {
        area: 'people',
        id: '5a541a44-b285-44ab-9e36-3853c710db68',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        undo: {
          id: '5a541a44-b285-44ab-9e36-3853c710db68',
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
        id: 'ad2fdce1-7342-4fa8-9798-755f7129c0fd',
        title: 'Reunião Padaria Trigo Bom (19/12)',
        open: '/teams/pomar/notes',
        undo: {
          id: 'ad2fdce1-7342-4fa8-9798-755f7129c0fd',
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
        id: '5a541a44-b285-44ab-9e36-3853c710db68',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        undo: {
          id: '5a541a44-b285-44ab-9e36-3853c710db68',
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
                id: '45026f29-d4e9-4b14-8e16-a263c5f2b27d',
                at: '2026-12-19T16:55:03.022Z',
                text: 'Padaria Trigo Bom: fechou 200 pães de fermentação natural por semana a partir de 06/01, entrega às terças',
                sessionId: 'conversa-demo',
              },
            ],
          },
        },
      },
    },
  },
  {
    name: 'personal_person_update',
    output: {
      updated: {
        area: 'people',
        id: '5a541a44-b285-44ab-9e36-3853c710db68',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        undo: {
          id: '5a541a44-b285-44ab-9e36-3853c710db68',
          rev: 3,
          fields: {
            name: 'Ana Souza',
            relation: 'Cliente',
            notes: '',
            contact: 'ana@trigobom.com.br · (11) 91234-5678 · (11) 98888-7777',
            dates: [],
            routines: [],
            log: [
              {
                id: '45026f29-d4e9-4b14-8e16-a263c5f2b27d',
                at: '2026-12-19T16:55:03.022Z',
                text: 'Padaria Trigo Bom: fechou 200 pães de fermentação natural por semana a partir de 06/01, entrega às terças',
                sessionId: 'conversa-demo',
              },
              {
                id: '4e678dc9-5736-4224-8689-213fa6805122',
                at: '2026-12-19T16:55:03.024Z',
                text: 'Prefere ser chamada por WhatsApp',
                sessionId: 'conversa-demo',
              },
            ],
          },
        },
      },
      note: 'Nothing was saved yet: the person confirms this in the chat with one click. Tell them in one line what is waiting for their OK.',
      proposed: {
        area: 'people',
        title: 'Ana Souza',
        open: '/teams/pomar/people',
        reason: 'replaces',
        op: {
          kind: 'person.edit',
          id: '5a541a44-b285-44ab-9e36-3853c710db68',
          baseRev: 3,
          fields: {
            name: 'Ana Souza',
            relation: 'Cliente',
            notes: '',
            contact: 'ana@padariatrigo.com.br · (11) 91234-5678 · (11) 98888-7777',
            dates: [],
            routines: [],
            log: [
              {
                id: '45026f29-d4e9-4b14-8e16-a263c5f2b27d',
                at: '2026-12-19T16:55:03.022Z',
                text: 'Padaria Trigo Bom: fechou 200 pães de fermentação natural por semana a partir de 06/01, entrega às terças',
                sessionId: 'conversa-demo',
              },
              {
                id: '4e678dc9-5736-4224-8689-213fa6805122',
                at: '2026-12-19T16:55:03.024Z',
                text: 'Prefere ser chamada por WhatsApp',
                sessionId: 'conversa-demo',
              },
              {
                id: '136e80e2-5ed5-44b5-8720-e113bb373091',
                at: '2026-12-19T16:55:03.024Z',
                text: 'Mudou o e-mail para o domínio novo da padaria',
                sessionId: 'conversa-demo',
              },
            ],
          },
        },
        changes: [
          {
            field: 'contact',
            from: 'ana@trigobom.com.br',
            to: 'ana@padariatrigo.com.br',
          },
        ],
      },
    },
  },
  {
    name: 'personal_person_create',
    output: {
      note: 'Nothing was saved yet: the person confirms this in the chat with one click. Tell them in one line what is waiting for their OK.',
      proposed: {
        area: 'people',
        title: 'Bruno Lima',
        open: '/teams/pomar/people',
        reason: 'autosave_off',
        op: {
          id: '7270e93c-2489-482c-8866-ce3debc1facb',
          kind: 'person.create',
          fields: {
            name: 'Bruno Lima',
            relation: 'Fornecedor',
            notes: '',
            contact: 'bruno@moinhoboavista.com.br',
            dates: [],
            routines: [],
          },
        },
      },
    },
  },
  {
    name: 'personal_note_create',
    output: {
      note: 'Nothing was saved yet: the person confirms this in the chat with one click. Tell them in one line what is waiting for their OK.',
      proposed: {
        area: 'notes',
        title: 'Pedido de farinha (19/12)',
        open: '/teams/pomar/notes',
        reason: 'autosave_off',
        op: {
          id: '7c36ebf4-1973-4baa-ae02-6ea45e1eef40',
          kind: 'note.create',
          fields: {
            title: 'Pedido de farinha (19/12)',
            body: 'Bruno: 40 sacos de farinha tipo 1 para 08/01.',
            category: '',
          },
        },
      },
    },
  },
] as const
