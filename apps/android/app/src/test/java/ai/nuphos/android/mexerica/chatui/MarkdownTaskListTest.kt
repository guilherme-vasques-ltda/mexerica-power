package ai.nuphos.android.mexerica.chatui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MarkdownTaskListTest {
    @Test
    fun parsesMixedAndNestedTaskLists() {
        val raw = "- [x] Done item\n- [ ] Pending item\n  - [X] Nested done"
        val items = parseTaskListBlock(raw)
        assertEquals(
            listOf(
                ParsedTaskItem(checked = true, text = "Done item", depth = 0),
                ParsedTaskItem(checked = false, text = "Pending item", depth = 0),
                ParsedTaskItem(checked = true, text = "Nested done", depth = 1),
            ),
            items,
        )
    }

    @Test
    fun returnsNullForPlainBulletLists() {
        assertNull(parseTaskListBlock("- Ordinary bullet\n- Another bullet"))
        assertNull(parseTaskItemLine("- Plain item"))
    }
}
