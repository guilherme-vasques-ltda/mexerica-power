# Personal Areas: My Tasks, People & Notes

All three areas are **strictly private per person and team**, synced across your devices when online (no offline write queue). Each area can be enabled or hidden in **Plugins** / settings (availability also depends on server flags).

## My Tasks (*Minhas tarefas*)
- Custom lists plus a default **Inbox** list (pressing Enter in quick-add sends items there).
- Views: **Overdue**, **Scheduled**, **Whenever**, **Later**, **Completed**, **Archived**, **Next 7 days**, and **Today's progress**.
- Supports priority, due date/time with time zone, and recurrence (completing a recurring item generates the next one).
- **Limits:** up to **50 lists** and **500 tasks** per person per team.

## People (*Pessoas*)
- Personal contact book separate from team channels: a category (relationship such as client, supplier, family or team), contact info (e-mails and phones), notes, important dates, follow-up routines and a dated **history** of recent facts.
- **History:** each line has a date and, when it came from a chat, the chat it came from. The newest **30 lines** are kept (up to 400 characters each). On the Desktop, the contact page shows it newest first, each line with its date and **Open conversation** when it came from a chat; you can add a line (**Add to the history…**) or remove one. On a server that does not keep a history yet, the field to add does not appear. iOS and Android show the history later.
- **Contact page (Desktop):** choosing a person opens their page beside the list: initials, name, category (change it right there in the category menu), contact, history, notes, dates and routines. **Edit here** turns the page into the form in the same place (Ctrl/Cmd+S saves, Esc goes back). The list shows each person's category and newest history line.
- **Complete details (*Completar dados*):** optional action that checks your own saved Notes for missing contact info (such as an email mentioned in a meeting note), shows the match for your confirmation, and fills **only empty fields** — never overwriting details you already typed.
- **Limits:** up to **500 people**, **20 important dates** per person, and **20 routines** per person.

## Notes (*Notas*)
- Card wall or list view, built-in categories including **Meetings (*Reuniões*)**, colors, pinning, archiving, and search across titles and bodies. Local drafts survive brief disconnects while the tab stays open.
- **Local meeting recording:** inside Notes on Desktop, **Record meeting** captures your microphone directly on your computer (no visible bot in the call, up to 20 minutes) after explicit participant consent, keeps recording across app navigation, transcribes with your configured transcription service when available, and saves the transcript and excerpt as a note under **Meetings** (with recovery actions to retry, copy text, or download audio if saving or transcription fails).
- **Personal Insights:** inside Notes, **Insights** summarizes your active (non-archived) meetings and notes in local time over **7 days**, **30 days**, or **All time** (active days, median duration, weekday distribution once you have at least 5 meetings in the range, and simple local milestone badges).
- **Limits:** up to **1,000 notes**, **100,000 characters** per note, up to **50 search results** (query max 200 chars).
- **Privacy note:** Personal Notes are private to your account and team on the server, **not** end-to-end encrypted with the Vault (unlike **Project private notes ("Only me")**, which are Vault-encrypted with `A256GCM`).

## How Berga and Bots use Personal Areas
- When an area is enabled, Berga and your private Bots have **8 tools**, used right away with no approval card: list/create tasks; find/create/update people; find/create/update notes.
- **Saving on their own (on by default):** Berga and your Bots keep what is useful later without asking first — a decision, a meeting summary, an agreed plan or a useful fact goes to **Notes**; a new person with an e-mail or phone goes to **People**; a known person who gained new information gets their contact updated, with a dated line in its history. Each save shows one short line in the chat (for example "Contato atualizado: Ana Souza") with **Open** and **Undo** (Undo removes a new entry or puts an updated one back as it was; if the entry changed since, open it instead).
- **Replacing waits for you:** adding is saved at once (a new phone beside the old one, a category where there was none, a history line, text at the end of a note). Replacing something saved (a different phone or e-mail, another name or category, rewritten notes or note text) is never automatic: the old value stays and the chat shows the change ("Trocar em Ana Souza: Contato: old → new") with **Substituir**; nothing changes until you press it.
- **Turning it off:** **Plugins → App areas → Save on their own**. Off, nothing is written to Notes or People by Berga or your Bots, not even when you ask in the chat: each save shows as a suggestion with **Salvar**, and only your click saves it. The areas themselves stay on.
- **No duplicates:** before adding someone they look the person up; the same e-mail or phone is always the same contact, and a matching or similar name is checked first, so the existing contact is updated instead of a second one being created. Notes on the same subject get text added instead of a new note.
- **Look up before acting:** before talking about a person or acting on them, they read the contact (category, details, notes and latest history).
- **Never secrets:** passwords, PINs, verification codes, API keys, tokens or anything from the Vault are refused and never saved in a note or contact; keep them in the Vault.
- **Editing or deleting:** agents can update entries but never delete them; to remove one, use the area (or Undo right after a save).
- **At most 5 saves per message.**
- **Strict privacy gate:** these tools work **only** in your **private 1:1 chat** during a direct turn you sent — never in group chats, external channels (Slack/WhatsApp), scheduled triggers, or automatic wakes. No teammate or other person's Bot can ever read them.
