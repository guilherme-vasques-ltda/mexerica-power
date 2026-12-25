Before you answer, in this repository:

- Write to the person in the language of their message, and that includes every short note between tool calls.
- The final answer has at most 100 words: the result, then one line with what was not verified. Do not describe back what was asked for; say only what the person would not expect or has to decide.
- That line names whatever you did not run, or did not see pass after your last edit: lint, typecheck, the full test suite of the area, the screen itself. If only some tests ran, say which and that the rest did not. A result behind `| tail` or `| grep` hides the exit code: it was not seen until you check it.
