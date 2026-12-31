# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0.0, any version may break things.

## [Unreleased]

## [0.2.0] - 2026-12-31

### Added

- `Assistant`, `useChat` and `readAnswer` read the streams of Claude, OpenAI, Ollama and the Vercel AI SDK, and
  show thinking, tools, approvals, sources and errors with the matching component.
- `smart` chooses the view from the content: tables of numbers can be shown as a chart, steps can be ticked,
  and patches show before and after. It is on in `Assistant` and off in `StreamingAnswer`.
- `BarChart` and `LineChart`. `readPatch` reads a patch for `CodeChanges`, which can now hide its line numbers.
- Tools on the live page, one of which asks first.

### Changed

- `ErrorNotice` says that the connection or the AI service dropped out, because it can be either.
- The package grew from 171 KB to 193 KB, compressed.

## [0.1.0] - 2026-12-31

### Added

- `StreamingAnswer` and `Markdown` show Markdown or JSX while it arrives, together with your own components.
- `PromptBox`, `UserMessage`, `MessageActions`, `Queue` and `useFollow` for the chat.
- `Thinking`, `ToolCall`, `ToolGroup`, `Plan` and `Approval` for what the AI does.
- `Sources`, `CodeBlock`, `CodeChanges` and `ErrorNotice`.
- A text engine written in Blood that reads only what is new, colours code and compares changes.
- A scripted demo, a page to talk to a real AI, and timings against other libraries.

[Unreleased]: https://github.com/LalithaDornipati/blood-ai-ui/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/LalithaDornipati/blood-ai-ui/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/LalithaDornipati/blood-ai-ui/releases/tag/v0.1.0
