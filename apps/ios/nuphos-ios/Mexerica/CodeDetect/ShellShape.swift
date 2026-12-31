import Foundation

/// Tells terminal commands from sentences about them.
enum ShellShape {
    /// Commands that are only recognized with one of their own subcommands.
    private static let subcommands: [String: Set<String>] = [
        "git": codeWords("add apply bisect blame branch checkout cherry-pick clean clone commit config diff fetch init log merge mv pull push rebase remote reset restore revert rm show stash status submodule switch tag worktree"),
        "npm": codeWords("audit ci exec i init install link login outdated publish run start test uninstall update view"),
        "pnpm": codeWords("add build dev dlx exec i install remove run start store test up update"),
        "yarn": codeWords("add build dev dlx install remove run start test upgrade workspace"),
        "bun": codeWords("add build create install pm remove run test update x"),
        "deno": codeWords("cache compile fmt install lint run task test"),
        "docker": codeWords("build buildx compose container cp exec image images inspect kill login logs network ps pull push restart rm rmi run start stop system tag volume"),
        "kubectl": codeWords("apply config create delete describe edit exec expose get label logs patch port-forward rollout scale top"),
        "helm": codeWords("dependency install lint list repo rollback template uninstall upgrade"),
        "gh": codeWords("api auth gist issue pr release repo run secret workflow"),
        "cargo": codeWords("add bench build check clippy doc fmt install new publish run test update"),
        "go": codeWords("build env fmt generate get install mod run test tool vet"),
        "pip": codeWords("download freeze install list show uninstall wheel"),
        "pip3": codeWords("download freeze install list show uninstall wheel"),
        "uv": codeWords("add init lock pip python run sync tool venv"),
        "poetry": codeWords("add build init install lock publish remove run shell update"),
        "brew": codeWords("cask doctor info install link list search services tap uninstall update upgrade"),
        "apt": codeWords("install list purge remove search update upgrade"),
        "apt-get": codeWords("install purge remove update upgrade"),
        "terraform": codeWords("apply destroy fmt import init output plan state validate workspace"),
        "aws": codeWords("configure ec2 ecr ecs iam lambda logs s3 s3api sts"),
        "gcloud": codeWords("app auth builds compute config container projects run storage"),
        "systemctl": codeWords("daemon-reload disable enable reload restart start status stop"),
    ]
    /// Commands that are only recognized with an option, a path or an address.
    private static let tools = codeWords("cat cd chmod chown cp curl dig du export find grep head jq kill ln ls make mkdir mv node npx nslookup openssl ping psql python python3 redis-cli rg rm rsync ruby scp sed ssh source tail tar touch unzip wget xargs yt-dlp zip")
    /// Words of a sentence about a command, never of the command.
    private static let sentence = codeWords("a an and are but can cannot com como da de deu do does doesnt e el en erro error está estoy falha falhou failed fails for funciona funcionou how if is isnt it la my na nao no not o on or os para pero por porque quando que se sem the then this to um uma when why with works y you your")
    private static let maxLine = 4000
    private static let prompt = CodeShape(#"^(?:\$|❯|➜)\s+"#)
    private static let quoted = CodeShape(##""[^"\\]*(?:\\.[^"\\]*)*"|'[^']*'"##)
    private static let prefix = CodeShape(#"^(?:sudo\s+|[A-Z_][A-Z0-9_]*=\S*\s+)+"#)
    private static let notAscii = CodeShape(#"[^\x20-\x7e]"#)
    private static let sentenceEnd = CodeShape(#"[?!:,;]$|\w\.$"#)
    private static let plainWord = CodeShape(#"^[A-Za-z]+$"#)
    private static let comment = CodeShape(#"^#\s"#)
    private static let evidence = CodeShape(#"(?:^|\s)--?[A-Za-z]|&&|\s\||\s>{1,2}\s|:\/\/|(?:^|\s)[~.]?\.?\/|\w\/\w|\s\.{1,2}$|\s\S+\.\w{1,5}(?:\s|$)"#)

    /// How sure a line is a terminal command: 2 on its own, 1 beside other commands, 0 not one.
    static func level(_ line: String) -> Int {
        guard line.utf16.count <= maxLine else { return 0 }
        var bare = quoted.replacing(prompt.replacing(line, with: ""), with: "\"\"")
        if bare.hasSuffix("\\") { bare.removeLast() }
        bare = prefix.replacing(trimmedLine(bare), with: "")
        if notAscii.isIn(bare) || sentenceEnd.isIn(bare) { return 0 }
        let words = bare.split(whereSeparator: \.isWhitespace).map(String.init)
        guard let command = words.first else { return 0 }
        let known = subcommands[command]
        if let known {
            guard words.count > 1, known.contains(words[1]) else { return 0 }
        } else if !tools.contains(command) { return 0 }
        let args = Array(words.dropFirst(known == nil ? 1 : 2))
        if args.contains(where: sentence.contains) { return 0 }
        // Plain words in a row read as a sentence, unless an option takes them.
        let plain = args.indices.count { plainWord.isIn(args[$0]) && !($0 > 0 && args[$0 - 1].hasPrefix("-")) }
        if plain > (known == nil ? 1 : 3) { return 0 }
        if evidence.isIn(" " + args.joined(separator: " ")) { return 2 }
        if known == nil { return 0 }
        return prompt.isIn(line) ? 2 : 1
    }

    /// How many lines from `from` are one group of commands, if any.
    static func lines(_ lines: [String], _ from: Int) -> CodeLineScan {
        var commands = 0, sure = false, end = from, i = from
        while i < lines.count {
            let isComment = i > from && comment.isIn(lines[i])
            let level = isComment ? 0 : level(lines[i])
            if !isComment, level == 0 { break }
            while !isComment, lines[i].hasSuffix("\\"), i + 1 < lines.count { i += 1 }
            i += 1
            if isComment { continue }
            commands += 1
            sure = sure || level == 2
            end = i
        }
        return CodeLineScan(count: sure || commands >= 2 ? end - from : 0, next: max(end, from + 1))
    }
}
