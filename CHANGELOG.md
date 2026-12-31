# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0.0, any version may break things.

## [Unreleased]

### Added

- `renderMath` draws formulas in `$…$`, `$$…$$`, `\(…\)` and `\[…\]` with a renderer of your choice.
- `expressions` works out `{…}` in Markdown: sums, comparisons, `a ? b : c` and `map` over a list, also with your
  components in it. It is read, never run.

### Fixed

- The items of a list are close together again. They had the space of paragraphs.
- An answer that begins with a heading has no gap above it.

## [0.1.1] - 2026-12-31

### Fixed

- `useFollow` keeps following after a decision. It took the disappearing buttons for someone who scrolls up when
  the next step was just as high, or when the button was pressed with the space key.
- Rows that open, such as `ToolCall` and `Thinking`, are 44 px high on touch screens, like the buttons.
- Nothing is cut off in a chat that is only 288 px wide, also with text at 200 %. This was wrong in `MessageActions`,
  `Approval`, `ToolCall`, `Plan`, `Queue` and `CodeBlock`.

### Changed

- In `ToolCall` and `ToolGroup`, the result and the time go below the title when they don't fit next to it.

## [0.1.0] - 2026-12-31

### Added

- `StreamingAnswer` and `Markdown` show Markdown or JSX while it arrives, together with your own components.
- `PromptBox`, `UserMessage`, `MessageActions`, `Queue` and `useFollow` for the chat.
- `Thinking`, `ToolCall`, `ToolGroup`, `Plan` and `Approval` for what the AI does.
- `Sources`, `CodeBlock`, `CodeChanges` and `ErrorNotice`.
- A text engine written in Blood that reads only what is new, colours code and compares changes.
- A scripted demo, a page to talk to a real AI, and timings against other libraries.

[Unreleased]: https://github.com/LalithaDornipati/blood-ai-ui/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/LalithaDornipati/blood-ai-ui/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/LalithaDornipati/blood-ai-ui/releases/tag/v0.1.0
