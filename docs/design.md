# Design

Approved on 31 December 2026.

**What it is:** eight React components for AI apps, written in TypeScript. A small engine written in
Blood and compiled to WebAssembly does the text work.

**Why:** a public project like `billion_row_solver` that other people can install and try.

## Approaches considered

| Way | For | Against |
|---|---|---|
| **TypeScript components, Blood engine (chosen)** | Real web text, and the Blood to browser build already works here | Blood is pre-alpha |
| TypeScript components, Rust engine | Mature | New build setup, less unusual |
| Everything drawn by Blood's `ui` package | Most Blood | Text on a canvas can't be selected normally, and little TypeScript is left |

## Components

1. `PromptBox`: text, files, send and stop
2. `StreamingAnswer`: formatted text that doesn't jump while it arrives
3. `Thinking`: a short status that opens for details
4. `ToolCall`: what the AI is doing, and whether it is running, done or failed
5. `Approval`: shows exactly what will happen before you allow it
6. `Sources`: numbered links inside the answer
7. `CodeBlock` and `CodeChanges`: highlighting, copy, before and after
8. `ErrorNotice`: says what went wrong, offers a retry and keeps your text

## Rules

- Blood parses the incoming Markdown, colours the code and compares changes. TypeScript does the rest.
- If the engine can't load, answers and code still show as plain text.
- Model output is untrusted. HTML in an answer is shown as text, only http, https and mailto links
  work, and pictures become links so that an answer can't load anything by itself.
- Light and dark. One accent colour, set in one place.
- Works by keyboard, screen reader and phone. State is never shown by colour alone.
- The demo is one page with a scripted chat that uses all eight. No API key.
- The engine is timed against the same code in TypeScript. The result is published either way.

## Not included

Calls to AI services, storing chats, voice, and publishing to npm.

## Added later

- **Five components:** `MessageActions`, `ToolGroup`, `Plan`, `Queue` and `UserMessage`. Also "Try again" and times for tools,
  "Always allow" for approvals, and a way to keep the new question at the top.
- **JSX.** Models write Markdown, so that stays the default. The engine also reads the page's own components inside
  Markdown (`components`) and whole answers in JSX (`format="jsx"`). Both are parsed in Blood and never run.
- **Adapter.** `Markdown` takes the props of `react-markdown` and Streamdown, so that an existing assistant needs only another import.
- **One connection.** `readAnswer` turns the streams of Claude, OpenAI, Ollama and the AI SDK into one plain object, and
  `Assistant` draws it. The components still call no service: your server does, and keeps its key.
- **View from the content.** Rules in Blood look at each finished block and choose a chart, a checklist or a comparison.
  A wrong choice is worse than none, so an unclear table stays a table, and the original is always one click away.
