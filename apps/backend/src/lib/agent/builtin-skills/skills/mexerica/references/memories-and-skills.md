# Memories & Skills

On iPhone, open **You → Skill packs** when available to see the skills available in this workspace. To switch workspaces, go back to **You** and tap **Switch workspace**.

## Where to change a rule on Desktop

- **Agent settings** → **Global rules** for the read-only summary. Expand **Berga** for private coordination preferences. The CEO role is fixed. Select an Agent → **Instructions** for its mission. Use **Channels** for guidance shared only within a channel you own.
- **Memories and instructions** → **Personal** for your profile facts and preferences, **Team** for shared rules. A private topic can add local instructions.
- Each project keeps its own rules. For the **Team Wiki**, see `projects-drive-files` → **Team Wiki in Settings**. No instruction grants access or replaces approval.

## Memories and instructions (`Desktop → Settings → Memories and instructions`)
Memories are what Agents remember. Instructions are rules they should follow. The settings are in one place, but memories and instructions keep their own access and controls.

On Desktop, open either instruction list to switch directly between personal and team instructions. Each card shows whether the rule is active or paused. Active rules apply from the next turn. A team administrator can pause both lists with the team switch. Personal choices stay saved and take effect again when the team resumes instructions.

- **Personal → Memories:** private facts and preferences used for you in this team. **Personal instructions** are your own rules for your Agents and jobs in this team. If you use **Sync my setup**, the instructions from `CLAUDE.md` also appear here; a later sync can update them. Account information is still in **Profile**.
  - In a private job on Desktop, choose **Save to personal memory** on a message you wrote. Edit it into a complete fact, then save to open the memory. It belongs to you in the selected team. This action uses native memory and follows the team switch, your pause and source restrictions. Use the memory detail to select automatic recall or correct a fact you previously saved.
- **Personal → Preferences:** **Pause personal memory** stops recording, recall, and reviews in this team (also pauses Autopilot operational rule suggestions). **Periodic reviews** toggles suggestions in **Reviews**. **Private jobs** supports up to **100 blocked sources** and **100 temporary jobs** that neither read nor save memories.
  - **Memory health** shows whether **Search by meaning** is **Working normally**, **Getting ready**, **Off on this server** or **Unavailable right now**. In every state except the first, Agents only find memories with matching words; nothing is lost. Whoever runs the server turns it on. **When to check** explains the default periods below and says how many memories need a check now. Older servers do not show these lines.
- **Team → Memories:** knowledge visible to the team; who can change a memory depends on their access. Members can read **Team instructions**, but only administrators and editors can change them.
- **Notebooks:** structured private Agent notebooks or shared channel notebooks (`Note`, `Decision`, `Summary`, `Deadline`, `Responsibility`, `Pending item`). States: `Active`, `Expired`, `Forgotten` (supports Restore or Erase permanently). Channel notebooks let you share with current members and show reader count. If the Agent finds no exact word match, it can retry a short question using key terms in the same notebook. Include the full name or ticket code. Check that the entry answers the question before using it.
- **Reviews:** personal cleanup suggestions (`stale`, `duplicate`, `conflict`, `correction`, `recurring`). Nothing changes until you explicitly accept or dismiss each suggestion.
- **Methods:** reusable personal workflows from Team Playbooks, repeated patterns accepted in Reviews, or a way of working kept from a chat. Requires **3 confirmations on completed private jobs** before approval, after which you can turn a Method into a **Personal Skill** (or revoke it later).
  - **Keep this way of working?** (Desktop): in a private job or your private chat with your own Agent, the Agent may offer to keep a way of working you settled together. The question appears above the message box with its rules open and does not stop the answer. If the Agent adds a rule before you answer, the question says it changed. **Remember** only adds a candidate to **Methods**, which still needs the 3 confirmations and your approval; **No** discards it and the same rules are not offered again. An unanswered offer expires in 14 days. Use **Remove** in Methods to take a kept one out. Not available while memory is paused, in temporary jobs, or in shared conversations and channels. The question is not on iPhone or Android yet.
- **Projects:** project memories synced across devices with explicit owner/reader controls and manual selection of what text goes to the server.

In **Personal → Memories** and **Team → Memories**, switch from **Active** to **Removed** to find removed memories in that scope. Older clients may still show separate settings entries.

### Saved answers (Desktop)

The saved-answer screens are on Desktop only for now, and appear when the server offers the feature. After answering an Agent's preference question, tick **Use this answer next time** and choose where it applies: this Agent, this project or the team. For a project or the team, the app first shows the exact text to be kept and who will see it. It is not used for approvals, payments, sending, access or passwords.

When an Agent uses one, the chat says **I used a saved answer**, with **Ask me this time** (sends a normal message) and **Change answer**. **Memories and instructions → Saved answers** lists them, with the details the question gave, who kept each one and who changed it since, to search, change or delete. The same question with different details is asked again or checked against the list, never answered on its own. With more than one answer, the Agent's wins, then the project's, then the team's. While memory is paused they are not used, and you can still delete them. Deleting one stops its use, but the notices already shown in a chat stay.

### When an answer depends on context

- Use the last relevant message to understand a follow-up. A preference about one audience or document does not establish what you want for every other one. If the requested detail is missing, the Agent should say what it could not verify.
- If you ask the Agent to use only an attachment, include the file. When it is missing the Agent should ask for it, leaving other workspace sources alone.
- For a company rule, check the current publication and its dates, amount boundaries and exceptions. Cite a project decision separately. If both apply and disagree, pause and ask their owners to reconcile them before acting. Reviewing an expense does not itself authorize payment.

### Why a memory appeared in the chat (Desktop)
Under a reply, **Looked up N memories** lists the memories the Agent searched or opened. Each one can say why it appeared:
- **same words:** the search found words you used. If search by meaning is not available on the server, every search result says this.
- **same meaning:** the wording is different, but the subject is the same.
- **words and meaning:** both.
- **pinned to your profile** and **you marked it as useful:** the current state of your own personal memory.

A memory the Agent opened directly, or one from an older conversation or server, has no search reason. Click a memory to open its details in **Memories and instructions**. If it was removed or you do not have access, the app says so and does not open it. Facts pinned to your profile are also given to the Agent automatically in private jobs; that automatic use is not listed in the chat. The iOS and Android apps and the CLI do not show these reasons yet.

In private jobs, a clearly named client, project or campaign can guide automatic personal memory. In Portuguese, name the campaign first, for example “Vamos falar da campanha aurora norte”. Then ask “Quem toca isso?”, “Até quando precisamos entregar?” or “Quanto temos de verba?”. A full name in lowercase also works when its boundaries are clear. A name in your current message takes priority. If several subjects could fit, name the one you want to use. Memories pinned to your profile remain eligible. The server operator can turn subject matching off.

### If personal memories could not be looked up

In a private job on Desktop, iPhone or Android, **I couldn’t look up your personal memories this time.** appears above the affected reply when its authorized automatic lookup fails. It stays with that reply when you reopen the conversation. You can repeat an important detail in your next message. A successful search with no matches, a paused or disabled memory setting, or unavailable authorization leaves the reply without this notice.

In **Personal → Preferences**, **Save automatically** and **Dreaming** are independent and off by default. When supported, automatic capture can save a short, clear preference or recurring habit from your own eligible private message. A private Agent’s memory stays with that Agent. Do not infer permanent preferences from a one-off request. Use the current message first. Skip lookup for a self-contained task. Check published policies before using team memory to fill gaps, and stop once the question is answered.

**Dreaming** checks a sample of the previous local day against a rotating set of personal memories after midnight while the server is running. It can suggest corrections in **Reviews**. You decide whether to apply them. It does not create a memory from every message, read private Agent memories, or publish to a Wiki.

**Memory model** (Desktop, **Personal → Preferences**) helps when a private search of personal memories finds nothing: a model shortens the search phrase for one more try.

- **Automatic**, where everyone starts: the API key the person used last in a conversation with an Agent, when the server reaches it. Without one, for example with only a subscription, Muse Ember 1.1 from Mexerica, at no cost to the person.
- **The person's choice always wins:** one of their connected keys and its model, Muse and its **Reasoning**, or **Local**, which sends nothing.
- **The screen says what is in use** and which company receives the phrase. If the model of the key is expensive, the cheapest one of the same company in that connection helps, and the screen says so.
- **Keys that can help:** Anthropic, OpenAI, Azure, Amazon Bedrock, xAI, Groq, Fireworks and OpenRouter with a model from Anthropic, Google, Meta, OpenAI or xAI. Others stay out because their terms may let them train on the request, or because Mexerica cannot tell. The app must be updated and the computer online.
- **If it fails, is slow or has no credit,** the search goes on without help. Mexerica never tries another company instead.
- **What is sent:** only the search phrase, never saved memories, and only when every word in it is in a message the person sent in that conversation. Searches with some words about health, faith, politics or money stay on the server. So do conversations that read the person's Chrome and accounts that withdrew the AI permission. Muse runs only on providers that OpenRouter lists as not storing requests routinely.

Team, group and automated turns do not use it, and it does not change the model that writes replies. The section appears only when the server offers it.

### Memory governance
For a personal or team text memory you can manage, mark it **Useful** or **Incorrect**, **Correct** its text (up to 2,000 characters), set a future **Validity** date, view **Version history**, **Remove** reversibly or **Forget permanently**. Correcting a personal memory turns off automatic recall for it. Check its validity date and select automatic recall again if wanted. Permanent forgetting clears the stored text and history and blocks automatic re-entry of the same text in that scope. Earlier messages and independent copies in other areas have their own controls.
- **Review earlier conversations** in the Desktop version history lists recorded consultations in the owner's active private app conversations, while memory is enabled and the owner still has access. Each correction has a separate review. Open a conversation to check what the reply says and mark it as reviewed. A consultation confirms a recorded lookup. Verify the wording and use in the original conversation. An absent list leaves the effect of the correction unknown.
- **Default freshness flags:** memories are never deleted automatically, but older records without a manual validity date are flagged as **stale** so you and Agents know to re-verify them first — **facts: 90 days**, **artifacts: 30 days**, **episodes: 14 days**. Pinned profile memories and preference/rule/policy memories never go stale by default. In the Desktop app these memories show **Needs a check** in the list, with an explanation when opened. Marking one **Useful** confirms it and restarts the period without changing its edit date; unmarking takes the confirmation back. Correcting it or setting a new validity also clears the flag. Before that, the **Validity** column shows a small bar that empties as the check gets closer (hover it for the days left, or the date you set); memories that never ask for a check keep it full, **Useful** adds a check mark, and expired or incorrect ones say so. The bar is only time, not a score of how true or used a memory is.
- **Checking several at once (Desktop, Personal → Memories):** filter the active list by **All memories**, **Need a check** or **Due in 15 days** (each with a count), tick the ones you want (up to 50 at a time) and pick **Still holds** (same as marking each one **Useful**), **Set validity** (one future date for all) or **Remove** (asks first; restore them from **Removed**). Erasing permanently stays one at a time. A memory that changed in the meantime is left as it was, and a message says how many. **Due in 15 days** covers memories close to the default period or to the validity date you set; for short periods it starts halfway through. Older servers do not show the filters, and Team memories do not have them.

**Reserved Agents:** the memory a reserved Agent saves stays bound to that Agent: no other Agent finds it, and a search from another Agent or with no Agent does not return it. Its helper jobs save no memory of their own. An Agent that already exists cannot be turned into a reserved one, so a reserved Agent starts with no earlier memories or Playbooks of its own to carry over. A memory shared with the whole team is saved only after you approve everything that leaves: the text, the one-line title, the search words and the categories. A reserved Agent never replaces a shared memory, and replaces only its own private ones.

## Skills (`Settings → Skills`)
Reusable instruction packages that teach Agents how your team works. Skills guide behavior — they never grant extra tools or permissions beyond what an Agent already has.
- With team approvals enabled on Desktop, administrators can open a team skill and choose **Compare versions**. Pick a version to see changed lines. **Suggest version** sends the earlier instructions for approval and keeps the current version running. Only one suggestion can wait at a time. If other files changed, you can only compare. History keeps up to ten replaced texts from tracked changes and is cleared when the skill is deleted.
- **Scopes:** **Team** (shared with everyone; overrides a Personal skill with the same name) and **Personal** (used only in your own turns on your Agents and Jobs). Requires skills storage configured on the server.
- If storage is slow, a skill may be missing. Mexerica waits up to three seconds for a refresh and checks saved copies before use. If you need a missing skill, wait and try again.
- **Ways to add skills:**
  - Ask an Agent (**Create a skill for me**) or upload/edit files in the detail panel.
  - **Import from this computer** (or mirror continuously via **Settings → Sync my setup**).
  - **Install & update from GitHub.**
  - **Link to GitHub** (when enabled, on by default): links a skill to a GitHub repo/branch/folder, tracks commits, lets you pick **Tell me and wait for my review** or **Do not check**, review changed/executable files, skip a version, or unlink.
    - To compare your version with a new one, see “Review a skill update on Desktop” below.
  - **Skill packs** (on by default; the server can turn it off): official curated packs downloaded from reviewed GitHub commits (up to **50 skills** per install/update; locally edited skills are never overwritten). Current packs:
    - **Matt Pocock skills** (MIT): engineering and productivity skills for coding agents.
    - **Cinetic** (MIT, by Leonxlnx): motion design for launch films, product demos and explainer videos rendered from code. Pick **cinetic-studio** for new films; it needs Python 3.10+ with NumPy (the Agent installs NumPy in the film's own Python environment) and FFmpeg with ffprobe. On a server or self-hosted Agent computer, FFmpeg installs by itself the first time the Agent runs it (about 430 MB, needs network access). On a Mac, Windows or Linux computer running Mexerica Desktop, install FFmpeg there first (for example `brew install ffmpeg` on a Mac). The older **cinetic** skill renders with Remotion and Node 22+; Remotion has its own license, paid for companies with more than 3 people.
    - **Video editing** (MIT, ffmpeg-skill by kajisho5): the Agent edits recordings the person already has: cuts pauses, makes them vertical, adds captions, picks the best moments, joins clips, adds a logo. To generate new footage or build a film from a script, use the video studio instead.
      - Use it only with the person's own videos or ones from somebody they trust: it does not isolate a hostile file. The video is edited on the computer where the Agent runs; what is said becomes text that the AI in use reads.
      - The person installs nothing by hand. What is missing is downloaded once, after they approve one command: FFmpeg (57 MB on a Mac with an Apple chip, 120 MB on Windows), the editor (42 MB) and, for captions and choosing moments by speech, a speech model (250 MB, Whisper small, Apache 2.0). FFmpeg comes from gyan.dev (Windows) or Martin Riedl's builds (Mac, Linux), at a fixed version; one the person already has is used instead. Node.js is the app's own. It needs the app version that brought this, or newer.
      - **Stop** ends the edit within seconds, also one that goes on between commands, and removes its unfinished files. Ending the answer or closing the app does the same.
      - It reads and writes only the folder the person names and its own cache, so a logo or a song goes in that folder too. It never replaces a file: each result has a new name. Mexerica picks the editor's version; it does not update by itself.
      - Hesitations in Portuguese may stay in, and names and numbers in captions need checking. The built-in AI cannot run it: use Claude Code, Codex, OpenCode or another AI that runs commands.
  - **Discover skills** (on by default): search the public `skills.sh` catalog through your server, preview files, and install from the author's GitHub after confirming a safety checkbox (nothing executes during install).
- **A skill you put in the Agents' folder by hand stopped working:** the `.claude/skills` and `.agents/skills` folders inside the workspace folder are managed by Mexerica, and Agents do not use skills placed there by hand. Your files are not deleted: when a job starts, or at a later start, they move to a folder named `kept-skills-` plus a short code, inside `.claude` or `.agents`. If the whole `.claude` or `.agents` folder was a shortcut to another place, only the shortcut is renamed (`kept-claude-…` or `kept-agents-…`) and the files it leads to stay as they are.
  - **To find them on Desktop:** open this computer's settings in **Settings → Computers** and click **Open** next to **Workspace folder**. `.claude` and `.agents` are hidden folders, so turn on hidden files in your file manager. On a self-hosted Agent computer the workspace folder is `/workspace`, and its log says where the files went.
  - **To use them again:** upload the skill's files in **Settings → Skills**, or copy its folder to `~/.claude/skills` on your computer and use **Import from this computer** or **Settings → Sync my setup**. If you put them back in the same folder, they move again. After an app update, a `kept-skills-` folder can also hold older skills Mexerica had put there; delete it when you no longer need it.
- **Approval of team skills** (on by default; the server admin can turn it off): the **Approval** button on the Team skills toolbar opens a page where an administrator picks what happens when anyone, or an Agent, adds a new team skill or changes one that exists:
  - **Allow** (default, as before): new skills and changes work right away.
  - **Ask for approval:** a new skill is saved but waits on that page, with a count on the button. It does not run and Agents do not see it until an administrator approves it. A member's change to an existing skill (from the app, an Agent or a GitHub update) becomes a **new version** that waits the same way, marked "New version waiting" in the list: the approved version keeps running, and Agents keep getting it, until an administrator approves the new one. The administrator sees who added or changed it (or that an Agent did), its files, and for a new version which files it adds, changes or removes, one at a time ("1 of N"), and picks **Approve** or **Decline**. Declining a new skill removes it; declining a new version discards only the new version. If the skill changes while it is being reviewed, it must be reviewed again.
  - **Block:** no one can add a new team skill (from the app, an Agent, GitHub, Discover, packs or moving a personal skill to the team), and only an administrator can change skills that already exist.
  - **In the conversation** (Desktop, a pilot the server admin turns on per team): when an Agent's change to an existing skill waits, a card in that conversation names the skill and who it was for. Opening it compares the current and proposed instructions and lists other files it changes. **Review in Skills** opens the approval page, where the decision is made. If the change or the approved version moves on, the card asks to check again. Changing instructions grants no access and sends nothing. New skills, people's edits, long instructions and iPhone and Android stay on the Skills page.
  - Under **Ask for approval** and **Block**, only an administrator can delete a team skill or one of its files; a member, an Agent or a scheduled job cannot. A new skill still waiting for approval can still be deleted.
  - An administrator's own changes in the app go straight in under every setting. Only an administrator in the app changes the setting or decides; members see the page read-only, and an Agent never approves. A change or deletion made by an Agent, a job or a CLI login counts as a member's, even when it belongs to an administrator. Personal skills are not affected. Older apps follow the setting too, since the server enforces it. A new skill waiting for approval is left out of the team export.
- **Security scan (Policy v5):** runs on every uploaded/imported skill (max **1,000 files**, **25 MB total**, **10 MB per file**, **2 s** scan timeout). It reads the files on your server, runs nothing and sends nothing out:
  - **Blocked:** embedded secrets, unsafe file paths (`..`, control chars, `.merge-fingerprint`), instructions to exfiltrate credentials/tokens, a script or command that sends your personal keys (such as `~/.ssh` or `~/.aws/credentials`) or the whole environment to a server, and orders hidden from you in invisible characters, comments or hidden text.
  - **Requires review:** orders to bypass permissions/approvals or remote code execution (`curl | bash`). The same goes for an SVG that can act: a script, an event such as `onload`, `foreignObject`, a DTD or entity, or an address outside the drawing. Describing an option that skips a confirmation, such as `--yes`, no longer refuses a skill.
  - **Incomplete:** binary/non-UTF-8 files (including PDF/GIF), missing/empty `SKILL.md`, or size/timeout limits. PNG, JPEG and WebP images, WOFF, TTF and OTF fonts and MP3 sounds are accepted when the name, the bytes and the size agree, with a warning: the text inside them is checked, the picture or sound is not. An SVG that only draws is accepted with the same warning.
  - **Warnings that do not stop the skill** (returned by the same APIs and tools as the readiness check): it downloads and runs code, follows instructions from a web page, tells the Agent to ignore other instructions or to act without asking, runs encoded code, reads a file with keys and uses the network, erases whole folders, changes what starts with the computer, has invisible characters or a link that imitates another site, or has a licence that limits use (such as GPL, non-commercial or all rights reserved).
  - **Skills already installed:** when a rule changes and a skill in use no longer passes, Agents keep using it. The Desktop marks it **Needs your decision** on the Skills page and shows a system notification once; its details say why and offer **Keep using** and **Stop using**. An administrator decides for a team skill, each person for their own, and the choice can change later. New files ask again. Only a skill that sends your keys away or has hidden orders stops by itself: it shows **Stopped**, with the same notification, until its files are fixed or it is deleted. iPhone, Android, the CLI and the extension do not show the mark; the rule holds for every Agent.
  - The check finds known patterns. It can miss a harmful skill written in ordinary words, so install only from people you trust.
- **Readiness check (non-blocking warnings):** when a skill passes the security scan, the skill upload and GitHub preview/install APIs and Agent skill create/update tools also return advisory warnings (not yet shown as a card in the Desktop UI) if `SKILL.md` is missing YAML frontmatter (`name` and `description`), its `name` does not match the skill folder, its `description` exceeds **100 characters**, or its body references a `scripts/<file>` helper missing from the skill package. Warnings never block saving, installing, or delivering legacy skills.

### Review a skill update on Desktop

On Desktop, open the linked skill and choose **Review skill update**. **Your version** and **New version** show changed instructions side by side, including the description. If the installation can be verified, **Your edits since installing** shows your changes separately. **Keep my version** keeps the installed files and hides that update until you choose **Review again** or the skill's files change on GitHub.

Other files changed here are listed by name, because updating replaces or removes them. To replace edited files, confirm after comparing. A skill linked before this review existed is treated as edited unless its files came from GitHub, so it also asks first. While a member's or an Agent's change to the skill waits for approval, updating is blocked until an administrator decides on that change. Changes made to the source or installed files during the review require a fresh check. The team's approval policy still applies.

## Connections and skills per Agent

If a team skill set to **On request** is unavailable, the owner sees a notice in **Skills** and in chat details in an updated Desktop app. An older one does not show this notice. Select **Try again** to refresh the list without changing access or saved choices.
The owner of an Agent can decide how the Agent sees each thing it may already use: connected tool servers, Mexerica Plugins connections, connected accounts such as Titanos, and team skills. Built-in skills are not in the list. On Desktop, open **Agent settings**, pick your Agent and select **Skills**. **Manage skills** opens the library. Pick **Team** or **Personal**, then discover a skill, import from your computer or install from GitHub. Team skills are offered by default once approved. Personal skills follow you on your turns with Claude Code and Pi.

The Agent's own package lists its installed skills and required connections separately. The built-in AI does not load these skills. The choices below configure what a compatible AI is offered. They take effect for this Agent as soon as you choose. They also appear for services under **Connections**. In chat details look for **Connections and skills**.
- **Always** (the default, as before): ready every time.
- **On request**: the Agent sees one short line about it and loads it only when needed, by asking for it by name. It shows from the Agent's next message in that chat, stays for that chat only, and the Agent can drop it again (it stops working right away and leaves the Agent's instructions from its next message). A pack loaded in a message only works from the next message.
- **Off**: hidden from the Agent. The Agent cannot load it either.
Servers and connections that are Off, or On request and not loaded, are also refused if the Agent tries to use them. **Team skills are different:** On request and Off only stop offering the skill to the Agent, from its next message; they do not block the skill's files, so do not use them to keep a skill's content secret from an Agent.
When someone else talks to the Agent in its own shared conversation, the owner's connections are not named in the short list. In a channel the Agent works on its owner's behalf, so an On request connection can be named and loaded there; one that is Off is still refused.
A Mexerica Plugins connection carried over from an older setup is not in the list and keeps working as before.
Choosing a state never gives the Agent new access: it can only narrow what it already has. Approvals and permissions stay exactly the same (a tool that asks for approval still asks). Another chat or another Agent does not inherit what was loaded, and if the Agent loses access to something, it is removed the next time. The short list is kept small (about 40 entries and 4 KB), and with no "On request" items there is no list at all.

### Team controls

In Settings → Memories and instructions → Team → Team instructions, an administrator can turn off memory and standing instructions independently. This keeps saved content. The instructions switch covers team and personal snippets, not the Agent's own identity or its project rules. Each member can turn off personal instructions separately. Turning the team switch back on preserves personal choices. New turns follow the settings. Older messages remain in history.

## Como escolher a fonte

Comece pelo pedido atual, a equipe aberta e quem vai ler a resposta. Se o pedido já traz o necessário, responda. Se a pessoa pediu uma fonte específica, respeite esse limite mesmo quando a busca vier vazia. Consulte uma fonte por vez e pare quando o trecho responder à pergunta.

| Pergunta | Onde verificar | O que conferir |
| --- | --- | --- |
| “Como prefiro receber o resumo?” | Instruções pessoais e, se faltar um detalhe, memória pessoal disponível no privado | Preferência declarada, assunto e exceções |
| “O que combinei com a Ana?” | Pessoas, no privado | Contato certo, assunto e data do acordo |
| “Onde anotei o plano?” ou “O que falta fazer?” | Notas para o plano, Minhas tarefas para pendências pessoais | Texto completo antes de substituir, tarefa ainda aberta |
| “Quem está na equipe? Quem pode aprovar?” | Diretório da equipe para identificar a pessoa, permissões atuais do recurso para a ação | Um cargo citado em conversa ou um contato salvo não comprova acesso |
| “O que ficou acertado aqui?” | Caderno do Agente ou do grupo atual, se disponível | Quem podia ler a entrada e quem vai receber a resposta |
| “Vale só para este projeto ou para a empresa?” | Wiki do projeto e publicação vigente da Wiki da equipe, se a comparação estiver disponível | Alcance, exceções, revisão e origem de cada texto |
| “Como repetimos o fechamento?” | Método pessoal aprovado no privado ou Playbook da equipe para um procedimento compartilhado | Quando usar, quando parar e como conferir o resultado |

Procure pelo nome completo e pelo detalhe em questão. Se uma busca autorizada vier vazia, tente um sinônimo concreto quando houver. Identifique a diferença entre “não encontrei o prazo”, “só consegui ler parte da nota” e “não pude consultar essa fonte”. Se faltar um dado essencial que só a pessoa pode esclarecer, faça uma pergunta específica. Não peça que ela cole material restrito ou ensine tudo de novo.

Em Pessoas, se dois nomes coincidirem, peça a empresa, o projeto ou outra pista antes de abrir o histórico. Preserve os contatos. Se só a ficha corresponder e faltar o acordo, tente uma vez o código ou nome do negócio da própria ficha para a pessoa confirmada. Em Notas, procure o código completo. Uma prévia longa com reticências pode omitir o meio da nota. Pare se ela já trouxer a resposta. Se só o assunto coincidir, informe qual detalhe ainda falta.

Para comparar políticas, confira a versão, a vigência e as exceções de cada empresa. No valor exato, “acima de” exclui o limite e “a partir de” o inclui. Uma revisão concluída não autoriza um pagamento. Se uma decisão do projeto dispensar uma revisão exigida pela empresa, cite as duas fontes e suspenda a ação até esclarecer a divergência.

## Como lembrar uma preferência

“Hoje, só os números” vale para este pedido. “Guarde que prefiro o resumo semanal em três linhas” identifica uma preferência duradoura. Em conversa privada autorizada, confira se já existe uma lembrança sobre o mesmo resumo. Guarde uma única frase com o contexto e as exceções que a pessoa indicou. Uma resposta de esclarecimento só vira lembrança permanente com confirmação explícita.

Para uma regra que deve valer sempre, indique **Instruções pessoais** na equipe certa. O idioma da conta, o estilo de resposta da equipe e as preferências privadas do Berga têm controles próprios. Um pedido em outro idioma pode ser atendido naquela língua sem alterar esses controles.

Adapte o tom ao pedido. Evite deduzir gostos, traços pessoais ou rotinas a partir de gírias, horários, ditado, mensagens citadas ou falas de terceiros. A opção de combinar o estilo nas respostas sugeridas usa padrões agregados de escrita em conversas privadas da mesma equipe. Veja **Suggested replies in Agent chats** no guia de Conversas. Esse recurso não cria uma memória pessoal.

## Como revisar uma lembrança

1. Identifique o fato exato e seu alcance. Em “a revisão agora é quinta”, confira qual revisão mudou e se a mudança é permanente. Uma exceção desta semana preserva o dia habitual.
2. Quando o Agente puder substituir uma lembrança que ele registrou, corrija a existente no mesmo escopo. Para algo que a própria pessoa escreveu ou aprovou, oriente a correção em **Memórias e instruções**. Evite criar uma segunda versão solta.
3. Uma lembrança antiga pode aparecer com aviso de revisão. Confira o fato antes de usá-lo. **Útil** registra a confirmação. Uma lembrança incorreta ou com validade vencida fica fora da consulta do Agente. O simples uso da lembrança não a confirma.
4. Diferencie pausar, remover e esquecer definitivamente. Pausar conserva o conteúdo. Remover permite restaurar. O esquecimento definitivo de uma memória de texto não altera o histórico da conversa, uma nota independente ou uma página publicada. Só anuncie a mudança que o aplicativo confirmou.

## Da rotina ao Método, à skill ou ao Playbook

“Toda sexta reviso os pedidos” descreve uma rotina. Criar um lembrete ou uma automação exige um pedido próprio. “Primeiro compare os totais, verifique as devoluções e pare se houver diferença” descreve um procedimento. Identifique o resultado esperado e confira se o procedimento funcionou.

- **Método pessoal.** Em conversa privada compatível, o Agente pode oferecer um procedimento acertado com a pessoa. Aceitar a oferta cria um candidato. Em **Métodos**, a pessoa confirma o uso em três trabalhos privados distintos e concluídos, depois aprova o Método. Cada trabalho elegível precisa conter o procedimento exato no pedido que antecedeu a conclusão. Três mensagens na mesma conversa não bastam.
- **Skill pessoal criada a partir de um Método.** A promoção é uma escolha separada. A skill consulta a versão aprovada quando necessária. Se o Método ficar indisponível ou for retirado, interrompa o uso. O texto de uma cópia antiga não atesta aprovação.
- **Playbook da equipe.** Registre somente uma solução verificada que possa ser compartilhada com toda a equipe. Confira se já existe uma para o mesmo problema. Abra a revisão aplicável e confira sinais, passos, exceções e evidência do resultado. Um caso antigo não garante o estado atual. Um Playbook ativo também pode servir de origem a um candidato pessoal.

Nenhuma dessas escolhas concede acesso, inicia uma automação, publica uma regra na Wiki ou substitui a aprovação exigida para a ação.

## Memória em grupos e projetos

Em grupo interno elegível, o Agente pode consultar o caderno daquele grupo e o conhecimento de equipe permitido. O Agente não grava no caderno do grupo. Uma pessoa com permissão pode registrar uma decisão ali. Se entrar um novo leitor ou Agente, uma entrada antiga pode ficar indisponível para uma resposta coletiva até que alguém autorizado revise o compartilhamento. Uma citação conserva a autoria original.

No privado, o dono pode pedir uma entrada no caderno daquele Agente. Um tópico separado do Agente usa apenas o próprio histórico e não lê nem grava memória persistente. O Berga só consulta memórias pessoais na ferramenta de memória. As áreas pessoais e a Wiki têm permissões próprias. Ao mudar de empresa ou equipe, confirme o contexto atual antes de responder e mantenha separados os registros de cada uma.

## Decisão do projeto e orientação da empresa

A decisão coletiva fica na Wiki do projeto e segue as permissões atuais desse projeto. Cite a fonte e a versão vigente quando disponíveis. Se o resultado trouxer só o texto, identifique o projeto e diga que a revisão não veio na consulta. Confira a publicação da empresa na Wiki da equipe. Uma sugestão, um rascunho ou um trecho de Playbook não comprova o que está publicado. Ao comparar empresas, comece pelo assunto comum na Wiki. Leia as páginas pertinentes e confira em cada publicação a data de vigência, se o limite inclui o valor exato e quais exceções se aplicam. Se faltar uma regra e a pessoa permitir outras fontes, consulte a memória da equipe com os nomes das empresas pendentes juntos. Apresente o que encontrar como pista, sem consultar dados pessoais para deduzir regras. Uma exigência de revisão não concede aprovação.

Se duas orientações aplicáveis divergirem, exponha os trechos incompatíveis e as duas fontes, peça revisão e aguarde antes da ação em conflito. Uma revisão substituída da empresa não é orientação vigente. Mantenha o texto do projeto no projeto e use o histórico da própria Wiki para desfazer uma mudança. Consulte **Two separate Wikis on Desktop** no guia de projetos para conferir a disponibilidade.

### Finding the right evidence

- Use the subject from the conversation and look up only the missing detail. For a restricted request, stay with the permitted sources. Ask for a missing attachment. A general preference does not establish a preference for a particular audience, document or project.
- For a comparison in team memory, ask the full question with both company names and the subject. Confirm evidence for each company separately. A full page can miss the second company. The server may make one focused lookup and recheck access before returning results. A missing side remains unknown.
- Check published company rules, versions and effective dates before relying on a remembered rule. Compare the project decision when relevant. If both apply and disagree, cite both and ask the owners to reconcile them before action.
- A search preview may mark adjacent identical passages with their repeat count. Use the original for a verbatim quote. Within one request, an unchanged record already visible above may be referenced instead of repeated. Stop when the answer is supported. After one focused retry, identify the missing detail instead of repeating the same lookup.
