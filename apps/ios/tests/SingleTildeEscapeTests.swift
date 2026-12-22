import Foundation

/// `SingleTilde.escaped` alone, without the views `nuphos-iosTests/SingleTildeTests` renders.
@main
enum SingleTildeEscapeTests {
    static func main() {
        for (markdown, expected) in [
            // Prose, and our own surfaces: posts, checklists, callouts and tables.
            ("Keep ~/a and~/b", #"Keep \~/a and\~/b"#),
            ("about ~3 GB to~5 GB", #"about \~3 GB to\~5 GB"#),
            ("~~double~~ and ~one", #"~~double~~ and \~one"#),
            (#"already \~ escaped"#, #"already \~ escaped"#),
            ("保留~/notes 與~/old", #"保留\~/notes 與\~/old"#),
            ("- [x] ~/a and~/b", #"- [x] \~/a and\~/b"#),
            ("> [!NOTE]\n> ~3 GB to~5 GB", "> [!NOTE]\n> \\~3 GB to\\~5 GB"),
            ("| ~1 | a~b |", #"| \~1 | a\~b |"#),
            // Code, links and math stay as written.
            ("`~/a and~/b` ~", #"`~/a and~/b` \~"#),
            ("```sh\nls ~/a ~/b\n```", "```sh\nls ~/a ~/b\n```"),
            ("~~~\n~/a ~/b\n~~~", "~~~\n~/a ~/b\n~~~"),
            ("> ```\n> ~/a ~/b\n> ```\n\n~", "> ```\n> ~/a ~/b\n> ```\n\n\\~"),
            ("Run:\n\n    cd ~/a\n\nthen ~b", "Run:\n\n    cd ~/a\n\nthen \\~b"),
            ("```mexerica-ui\n{\"text\":\"~1~\"}\n```", "```mexerica-ui\n{\"text\":\"~1~\"}\n```"),
            ("[x](https://example.com/~u) ~", #"[x](https://example.com/~u) \~"#),
            ("<https://example.com/~u> ~", #"<https://example.com/~u> \~"#),
            ("$$a~b$$ ~", #"$$a~b$$ \~"#),
            (#"\(a~b\) ~"#, #"\(a~b\) \~"#),
        ] {
            let escaped = SingleTilde.escaped(markdown)
            precondition(escaped == expected, "\(markdown) gave \(escaped)")
            precondition(SingleTilde.escaped(escaped) == escaped, "a second pass changes nothing: \(markdown)")
        }
        print("Single tilde escapes passed")
    }
}
