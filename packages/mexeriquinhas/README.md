# @mexerica/mexeriquinhas

The catalog of Mexeriquinhas: the 119 roles a Bot's face can show, in 12 categories, drawn
with the 22 3D art sets in `brand/assets/mexeriquinhas/`. Picking a role picks only how the
Bot looks; it adds no instructions or permissions.

`src/catalog.json` is the single source. Each role has:

| Field      | What it is                                                     |
| ---------- | -------------------------------------------------------------- |
| `id`       | What the server stores in a Bot's `avatar`. Never change it.   |
| `name`     | The character's own name. Not translated.                      |
| `en`       | The role in English: the Desktop's translation key.            |
| `pt`       | The role in Portuguese, kept for when the app adds Portuguese. |
| `category` | One of `categories`.                                           |
| `art`      | One of `arts`, never `base`. Several roles share an art set.   |
| `aliases`  | Extra search words (optional).                                 |

`defaults` lists the roles a Bot with no pick gets, one per art set, chosen by its id.
`notProfessional` lists the roles that show "Does not replace a professional".

## Changing a role

1. Edit `src/catalog.json`. Add roles at the end; keep every existing `id`, since Bots
   already store them. Do not reorder `defaults`: that changes the face of every Bot with
   no pick.
2. From the repository root, run `node scripts/sync-mexeriquinhas.mjs`. It copies the
   catalog to `apps/desktop/src/mexerica/catalog.json` and
   `apps/backend/src/lib/agent/mexeriquinhas.json`, and writes
   `apps/desktop/src/mexerica/catalogText.ts`.
3. A new or changed English text needs a translation in every file of
   `apps/desktop/src/i18n/locales/`; then run `node scripts/sort-locales.mjs` in
   `apps/desktop`.
4. `bun run test` at the root checks the catalog, the art files and that the copies match
   (`node scripts/sync-mexeriquinhas.mjs --check`).
