import Foundation
import Testing
@testable import nuphos_ios

enum MarkdownTaskListTests {
    @Test static func parsesMixedAndNestedTaskItems() {
        let md = "- [x] Done item\n- [ ] Pending item\n  - [X] Nested done"
        let segments = MarkdownTaskLists.segments(of: md)
        #expect(segments == [
            .taskList([
                MarkdownTaskItem(checked: true, text: "Done item", depth: 0),
                MarkdownTaskItem(checked: false, text: "Pending item", depth: 0),
                MarkdownTaskItem(checked: true, text: "Nested done", depth: 1),
            ]),
        ])
    }

    @Test static func keepsFormattedLabelsAndProseOnEitherSide() {
        let text = "Hoje\n- [x] **Pedido**\n- [ ] [Abrir](https://example.com)\nFim"
        #expect(MarkdownTaskLists.segments(of: text) == [
            .markdown("Hoje"),
            .taskList([
                MarkdownTaskItem(checked: true, text: "**Pedido**", depth: 0),
                MarkdownTaskItem(checked: false, text: "[Abrir](https://example.com)", depth: 0),
            ]),
            .markdown("Fim"),
        ])
    }

    @Test static func ignoresFencedCodeAndOrdinaryBullets() {
        let fenced = "```md\n- [x] Inside code\n```"
        #expect(MarkdownTaskLists.segments(of: fenced) == [.markdown(fenced)])

        for example in ["````md\n```\n- [x] Example\n````", "    - [x] Code", "- [ ] "] {
            #expect(MarkdownTaskLists.segments(of: example) == [.markdown(example)])
        }
        let bullets = "- Plain bullet\n- Another bullet"
        #expect(MarkdownTaskLists.segments(of: bullets) == [.markdown(bullets)])
    }
}
