package ai.nuphos.android.mexerica.codedetect

/** Commands that are only recognized with one of their own subcommands. */
private val SUBCOMMANDS = mapOf(
    "git" to wordSet("add apply bisect blame branch checkout cherry-pick clean clone commit config diff fetch init log merge mv pull push rebase remote reset restore revert rm show stash status submodule switch tag worktree"),
    "npm" to wordSet("audit ci exec i init install link login outdated publish run start test uninstall update view"),
    "pnpm" to wordSet("add build dev dlx exec i install remove run start store test up update"),
    "yarn" to wordSet("add build dev dlx install remove run start test upgrade workspace"),
    "bun" to wordSet("add build create install pm remove run test update x"),
    "deno" to wordSet("cache compile fmt install lint run task test"),
    "docker" to wordSet("build buildx compose container cp exec image images inspect kill login logs network ps pull push restart rm rmi run start stop system tag volume"),
    "kubectl" to wordSet("apply config create delete describe edit exec expose get label logs patch port-forward rollout scale top"),
    "helm" to wordSet("dependency install lint list repo rollback template uninstall upgrade"),
    "gh" to wordSet("api auth gist issue pr release repo run secret workflow"),
    "cargo" to wordSet("add bench build check clippy doc fmt install new publish run test update"),
    "go" to wordSet("build env fmt generate get install mod run test tool vet"),
    "pip" to wordSet("download freeze install list show uninstall wheel"),
    "pip3" to wordSet("download freeze install list show uninstall wheel"),
    "uv" to wordSet("add init lock pip python run sync tool venv"),
    "poetry" to wordSet("add build init install lock publish remove run shell update"),
    "brew" to wordSet("cask doctor info install link list search services tap uninstall update upgrade"),
    "apt" to wordSet("install list purge remove search update upgrade"),
    "apt-get" to wordSet("install purge remove update upgrade"),
    "terraform" to wordSet("apply destroy fmt import init output plan state validate workspace"),
    "aws" to wordSet("configure ec2 ecr ecs iam lambda logs s3 s3api sts"),
    "gcloud" to wordSet("app auth builds compute config container projects run storage"),
    "systemctl" to wordSet("daemon-reload disable enable reload restart start status stop"),
)

/** Commands that are only recognized with an option, a path or an address. */
private val TOOLS = wordSet(
    "cat cd chmod chown cp curl dig du export find grep head jq kill ln ls make mkdir mv node npx nslookup openssl ping psql python python3 redis-cli rg rm rsync ruby scp sed ssh source tail tar touch unzip wget xargs yt-dlp zip",
)

// Words of a sentence about a command, never of the command.
private val SENTENCE = wordSet(
    "a an and are but can cannot com como da de deu do does doesnt e el en erro error está estoy falha falhou failed fails for funciona funcionou how if is isnt it la my na nao no not o on or os para pero por porque quando que se sem the then this to um uma when why with works y you your",
)

private const val MAX_LINE = 4000
private val PROMPT = shape("""^(?:\$|❯|➜)\s+""")
private val QUOTED = shape(""""[^"\\]*(?:\\.[^"\\]*)*"|'[^']*'""")
private val PREFIX = shape("""^(?:sudo\s+|[A-Z_][A-Z0-9_]*=\S*\s+)+""")
private val NOT_ASCII = shape("""[^\x20-\x7e]""")
private val SENTENCE_END = shape("""[?!:,;]$|\w\.$""")
private val SPACES = shape("""\s+""")
private val PLAIN_WORD = shape("""^[A-Za-z]+$""")
private val COMMENT = shape("""^#\s""")
private val EVIDENCE = shape(
    """(?:^|\s)--?[A-Za-z]|&&|\s\||\s>{1,2}\s|:\/\/|(?:^|\s)[~.]?\.?\/|\w\/\w|\s\.{1,2}$|\s\S+\.\w{1,5}(?:\s|$)""",
)

/** How sure a line is a terminal command: 2 on its own, 1 beside other commands, 0 not one. */
internal fun commandLine(line: String): Int {
    if (line.length > MAX_LINE) return 0
    val prompt = PROMPT.isIn(line)
    val bare = line.replaceFirst(PROMPT, "").replace(QUOTED, "\"\"").removeSuffix("\\").trim().replaceFirst(PREFIX, "")
    if (NOT_ASCII.isIn(bare) || SENTENCE_END.isIn(bare)) return 0
    val words = bare.split(SPACES)
    val command = words.first()
    val known = SUBCOMMANDS[command]
    if (if (known != null) words.getOrNull(1) !in known else command !in TOOLS) return 0
    val args = words.drop(if (known != null) 2 else 1)
    if (args.any { it in SENTENCE }) return 0
    // Plain words in a row read as a sentence, unless an option takes them.
    val plain = args.withIndex().count { (i, word) -> PLAIN_WORD.isIn(word) && args.getOrNull(i - 1)?.startsWith("-") != true }
    if (plain > (if (known != null) 3 else 1)) return 0
    if (EVIDENCE.isIn(" " + args.joinToString(" "))) return 2
    if (known == null) return 0
    return if (prompt) 2 else 1
}

/** How many lines from [from] are one group of commands, if any. */
internal fun commandLines(lines: List<String>, from: Int): LineScan {
    var commands = 0
    var sure = false
    var end = from
    var i = from
    while (i < lines.size) {
        val comment = i > from && COMMENT.isIn(lines[i])
        val level = if (comment) 0 else commandLine(lines[i])
        if (!comment && level == 0) break
        while (!comment && lines[i].endsWith("\\") && i + 1 < lines.size) i++
        i++
        if (comment) continue
        commands++
        sure = sure || level == 2
        end = i
    }
    return LineScan(if (sure || commands >= 2) end - from else 0, maxOf(end, from + 1))
}
