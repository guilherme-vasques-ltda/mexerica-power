---
name: otto
description: "Create, schedule and publish posts for X, LinkedIn and Threads through the Otto tools."
---

# Otto: posts for X, LinkedIn and Threads

Otto writes the post in the person's own voice. You run the conversation and call the
`otto_*` tools; Otto writes the copy. Answer in the person's language.

## Rules

1. `idea` is a briefing, never a finished post: topic, angle, facts, audience, call to action.
   Text you write yourself spoils the person's voice.
2. Show Otto's text exactly as returned. To change it, call `otto_edit_post` with an
   instruction ("shorter", "stronger hook", "add the date"), never with replacement text.
3. When the result has a `verification` notice ("Isso pode soar como IA"), show the flagged
   excerpts and offer the fix; the fix is `otto_edit_post` with that finding's instruction.
4. Publishing and scheduling are public actions in the person's name. Read the draft with
   `otto_drafts` and call `otto_schedule` or `otto_publish_now` with its whole text (`items`),
   the network, the account name, the page and the time, exactly as returned. The
   person approves exactly that on a card; a "yes" in the chat is not the approval. A refusal
   means nothing was done; a changed draft is refused: read it again. A post with images or
   an article is published or scheduled in Otto itself: give the person its `ottoUrl`.
5. Generating and editing use the person's Otto credits. Do not create several versions
   unless asked, and never loop on an error.
6. A scheduled post has no public link yet. The `ottoUrl` opens the draft in Otto and needs
   the person's login; never call it the public link.

## Flow

1. `otto_accounts`: which accounts and networks this Bot may use, and their status. A network
   that is `expired` or `missing` must be reconnected by the person in Otto (Integrations).
2. `otto_create_post` with the briefing and the network.
3. Show the draft. Adjust with `otto_edit_post` as often as the person wants.
4. For a time: `otto_calendar` (what is already booked) and `otto_suggest_times`.
5. `otto_schedule` (two steps, rule 4) or `otto_publish_now` (two steps).
6. `otto_unschedule` takes a post out of the queue and keeps the text.

## Per network

- **X**: short and direct; one idea per post. Use `format: "thread"` for a sequence (X only).
  A link in the text costs about 3.6 times more credits; prefer the link in a reply.
  Up to 4 images.
- **LinkedIn (profile)**: one post, no threads. A first line that makes people click "see more",
  short paragraphs, a closing question. Up to 20 images.
- **LinkedIn page**: same as LinkedIn, with `linkedinPageId` from `otto_accounts`. Otto never
  falls back to the personal profile if the page fails.
- **Threads**: one post of up to 500 characters and one PNG or JPEG image. For a sequence,
  create one post per item and schedule them at least 10 minutes apart.

## Scheduling

- Pass the person's local time without offset (`2026-12-22T09:30`); Otto reads it in the
  account's time zone. Repeat the local time from the answer.
- `SCHEDULE_SLOT_TAKEN`: another post on the same network is within 10 minutes. Show it and
  propose another time.
- Batches: one `otto_schedule` per post, each approved on its own card.

## Radar

`otto_radar` ranks the person's own X posts (impressions, likes, replies, reposts, saves) by
topic and period. Use it to find what works before writing ("hooks with numbers did better").
LinkedIn has no history there, and current trends are not available.

## Errors

- "Sua cota acabou" / "Conta suspensa": only the person fixes it in Otto's settings.
- "Muitos pedidos em pouco tempo": wait and try once more.
- "Essa versão ficou parecida demais com um post recente": change the angle or the example.
- `otto_key_invalid`: the key stopped working; the person pastes a new one in Connectors → Otto.
