# Plan

Spec: [design.md](design.md). Built in this order, each step with its own tests.

1. **Engine** (`engine/*.blood`). Exports, all offsets in UTF-16 units so TypeScript can call `text.slice`:
   - `doc_open() -> u64`, `doc_close(h)`
   - `doc_push(h, bytes, done) -> u32` words ready, `doc_read(h, out)`; four words per op: kind, value, start, end
   - `highlight(bytes, lang, out) -> u32`, three words per token: kind, start, end
   - `diff(a, b, out) -> u32`, seven words per line: kind, old number, new number, start, end, mark start, mark end
2. **Bridge** (`src/engine/`). `loadEngine()`, `MarkdownStream`, `highlight()`, `diffLines()`.
3. **Components** (`src/components/`), one file each, and `src/styles.css`.
4. **Demo** (`demo/`).
5. **Timing** (`bench/`). The same parser in TypeScript, also used to cross-check the Blood one.

## What is most likely to break

- Text cut in the middle of an emoji between two chunks: must arrive whole.
- Any way of cutting a text into chunks: must end with the same result as the whole text at once.
- Half-finished formatting (`**bo`): must not flash stars on screen.
- Hostile text (10,000 opening brackets, `javascript:` links): must stay fast and safe.
- Enter while choosing a character in a Japanese or Chinese keyboard: must not send the message.
