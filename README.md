# blood-ai-ui

[![Test](https://github.com/LalithaDornipati/blood-ai-ui/actions/workflows/test.yml/badge.svg)](https://github.com/LalithaDornipati/blood-ai-ui/actions/workflows/test.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-0f6b75)](LICENSE)

React components for AI apps. Most AI models write Markdown. This library turns it into JSX elements while it arrives, together with your own components. The reading is done by an engine written in [Blood](https://github.com/anomalyco/blood) that runs as WebAssembly.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/demo-dark.png">
  <img src="docs/demo-light.png" alt="A chat in which the AI has listed two changes with its sources and asks for permission to change a file. The changed lines are marked." width="820">
</picture>

| Component | What it is for |
|:--|:--|
| `Assistant`, `useChat` | A whole answer from any of the big AI services: thinking, tools, questions, text, sources and errors. |
| `StreamingAnswer`, `Markdown` | Markdown or JSX that looks right at every moment, not only at the end. |
| `PromptBox` | Write a message, add files, stop the answer. The text comes back if sending fails. |
| `UserMessage` | What the person wrote. It can be changed and asked again. |
| `MessageActions` | Copy, new answer, good or bad, and earlier versions of an answer. |
| `Thinking` | One quiet line while the AI thinks. It opens for details. |
| `ToolCall`, `ToolGroup` | The steps the AI takes, with their time. Errors are visible without a click and can be tried again. |
| `Plan` | What the AI wants to do and where it is. |
| `Queue` | Messages that wait until the AI has finished. |
| `Approval` | Asks before something happens that matters. Can offer “Always allow”. |
| `Sources` | The numbered list under an answer. `[1]` in the text opens the source. |
| `CodeBlock`, `CodeChanges` | Code with colours and a copy button, and changes line by line. |
| `BarChart`, `LineChart` | Small charts with one colour, for the keyboard too. |
| `ErrorNotice` | What went wrong and what to do next, with a countdown if needed. |

`useFollow` keeps the newest text in view, or with `show: 'question'` the newest question at the top.

## See it

```bash
git clone https://github.com/LalithaDornipati/blood-ai-ui.git
```

```bash
cd blood-ai-ui && npm install && npm run dev
```

The chat in the demo is scripted. It needs no API key and sends nothing.

**Talk to a real AI** at `/live.html` on the same address. Pick Claude, which also gets tools for an invented café, or a model that runs on your computer with [Ollama](https://ollama.com) (`molmo3`, set in `demo/ask.ts`). The page works only in `npm run dev` and only from your own computer. Claude needs a sign-in once, and every question costs a little:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## Use it

The package is not on npm. Install it from the [newest release](https://github.com/LalithaDornipati/blood-ai-ui/releases/latest):

```bash
npm install https://github.com/LalithaDornipati/blood-ai-ui/releases/download/v0.2.0/blood-ai-ui-0.2.0.tgz
```

[SECURITY.md](SECURITY.md) shows how to check that GitHub built this file from the code here.

```tsx
import { Assistant, PromptBox, useChat, UserMessage } from 'blood-ai-ui'
import 'blood-ai-ui/styles.css'

function Chat() {
  const { turns, busy, send, stop } = useChat(({ text, signal }) =>
    fetch('/api/chat', { method: 'POST', body: JSON.stringify({ text }), signal }))

  return (
    <>
      {turns.map(turn => (
        <div key={turn.id}>
          <UserMessage text={turn.question} />
          <Assistant answer={turn.answer} />
        </div>
      ))}
      <PromptBox busy={busy} onSend={message => { void send(message.text) }} onStop={stop} />
    </>
  )
}
```

`/api/chat` is yours. It asks the AI and passes its stream on unchanged. Your key stays on your server. `demo/ask.ts` and `demo/live.tsx` show both sides, with tools.

You need React 19. In Next.js, import the components in a file that starts with `'use client'`.

## One connection for every AI

You don't have to say which AI answers. Every event is recognised by its shape:

| Service | What it reads | Tested with |
|:--|:--|:--|
| Claude | Messages API | Real answers, also with tools |
| Ollama | `/api/chat` and `/api/generate` | Real answers, without tools |
| OpenAI | Chat Completions and Responses API | Events written after its documentation, not the real service |
| Vercel AI SDK | What `createUIMessageStreamResponse()` sends, and `fullStream` | The real package with a pretend model |

Many other services speak the format of Chat Completions, so they should work, too. A text without any events also works.

**Tools that need a yes.** `Assistant` shows everything the tool will get, asks, and calls `onDecide`. Your server decides what happens next, so check the decision there. `toolTitle` and `approval` put your own words on it.

**Without React**, `readAnswer` gives the same answer as plain data. It never throws. What went wrong is in `answer.problem`:

```ts
for await (const answer of readAnswer(await fetch('/api/chat'))) console.log(answer.parts)
```

`problem.message` is what the service said. It can hold internal details, so `Assistant` does not show it.

## The view fits the content

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/chart-dark.png">
  <img src="docs/chart-light.png" alt="An answer about a café. Its table of months is shown as two line charts, one for revenue and one for guests, with a button that brings the table back." width="820">
</picture>

The AI writes ordinary Markdown and knows nothing about this. The engine looks at what arrived:

| In the answer | What people get |
|:--|:--|
| A table with numbers | A button that shows it as a chart, and back. |
| Three or more numbered steps | Boxes to tick. |
| A patch | Before and after, with a button for the original text. |

**Fixed rules choose the view, not a second AI.** So it is free, takes no extra time, and the same answer always looks the same. When a table is unclear, there is no chart: next to `950`, `1.234` can be more or less, depending on the language.

`Assistant` does this by itself. Turn it off with `smart={false}`, or only a part of it with `smart={{ steps: false }}`. For `StreamingAnswer` it is off until you add `smart`.

Ticks are kept only while the page is open. Steps are recognised in English and German.

## Your own components in an answer

Tell the AI in its instructions which components it can use, for example: *For numbers, write `<Chart title="…" data={[…]} />` on a line of its own.* Then pass them in:

```tsx
<StreamingAnswer text={answer} streaming={busy} components={{ Chart }} />
```

The rest of the answer stays Markdown, also between `<Card>` and `</Card>`. A tag shows up when it is complete. If an AI passes props that your component can't handle, only that component is replaced by a short note.

If your AI writes the whole answer in JSX, such as `<p>Hello <strong>you</strong></p>`, add `format="jsx"`. Some AIs answer in Markdown anyway. An answer without any tag is then read as Markdown.

### Formulas and calculations

Both are off until you ask for them, and work in Markdown answers:

```tsx
<StreamingAnswer text={answer} streaming={busy} components={{ Badge }}
  renderMath={({ tex, block }) => <Formula tex={tex} block={block} />} expressions />
```

- **`renderMath`** finds `$x^2$`, `$$…$$`, `\(…\)` and `\[…\]` and lets you draw them, for example with KaTeX or Temml. The library brings no TeX of its own. Prices such as $5 and $6 stay text. A formula that can't be drawn shows its source.
- **`expressions`** works out `{…}`, such as `{(7_000_000).toLocaleString('en')}`, `{score > 0.9 ? … : …}` with a number in place of `score`, or `{[…].map(row => <Badge>{row.name}</Badge>)}`. It knows sums, comparisons, `Math`, the usual methods of texts, numbers and lists, and your components. What it can't work out stays text.

**Nothing in an answer is ever run.** `expressions` only reads: it has no way to reach the page, and it stops when there is too much to do. Props can hold only plain data: texts, numbers, lists and objects. Functions, `onClick`, `ref` and `dangerouslySetInnerHTML` are left out. The values still come from an AI, so check them as you would check a form. This matters most for addresses and for anything your component does by itself.

## Put it into an assistant you already have

| You use | Change |
|:--|:--|
| `react-markdown` or Streamdown | Import `Markdown` from `blood-ai-ui`. `children` and `components` stay the same. |
| assistant-ui | Pass it as `Text` to `MessagePrimitive.Parts`, see below. |
| Vercel AI SDK | Draw `part.text` with it, for each part with `type === 'text'`. |

```tsx
<MessagePrimitive.Parts components={{
  Text: ({ text, status }) => <StreamingAnswer text={text} streaming={status.type === 'running'} />,
}} />
```

Plugins for `react-markdown` do not work here. For formulas, there is `renderMath`. `components` get the usual props, but no `node`. Code gets this library's `CodeBlock`, unless you pass your own `pre` or `code`. Import `styles.css` too, and add `streaming` so that half-finished formatting looks right.

These examples are checked against the types of assistant-ui 0.16.1, AI SDK 7.1.23 and react-markdown 10.1.0, not in a running app.

## Make it yours

Set one colour. The library makes it darker or lighter where the text needs it, in light and dark mode:

```css
:root { --ai-accent: #8c1d2b; color-scheme: light dark; }
```

Fonts and text size come from your page. Import `styles.css` before your own styles, so that yours win. All class names start with `ai-`.

## Good to know

- **Page rules (CSP).** The engine needs `'wasm-unsafe-eval'` in `script-src`. Without it, everything still works, but answers and code show as plain text.
- **Safety.** HTML in an answer is shown as text. Pictures become links, so an answer can't load anything by itself. Only `https`, `http` and `mailto` links can be opened.
- **Accessibility.** The aim is WCAG 2.2 AA. [ACCESSIBILITY.md](ACCESSIBILITY.md) says what is checked and what is not.
- **Size.** 200 KB compressed. Most of it is the engine.
- **Not in here.** Footnotes, links with their address at the end of the text (`[text][1]`), `www.` addresses without `https://`, headings underlined with `===`, and code marked only by four spaces. They stay readable as text. Also labels in other languages. The words on buttons can be changed only where there is a prop for it.
- **Blood is not finished.** Version 0.0.28 is an early version. The built engine is in this folder, so you need Blood only to change it.

## How fast is it?

Time to read and draw a whole answer that arrives in pieces of 16 letters:

| Answer | blood-ai-ui | Streamdown | `react-markdown` |
|--:|--:|--:|--:|
| 2 KB | 5.7 ms | 60 ms | 180 ms |
| 6 KB | 21 ms | 200 ms | 1,500 ms |
| 12 KB | 56 ms | 470 ms | 6,000 ms |

Median of 3 or more runs on an Apple M3 with Node 26.8.2 and React in production mode. The page is jsdom, so painting on a screen is not included. Code colours are off everywhere. Run it yourself after `npm run build` with `npm run bench:render`.

**The gain comes from reading only what is new, not from the language.** `react-markdown` reads the whole answer again for every piece. The same parser in TypeScript is about as fast as the one in Blood. Reading alone, in pieces of 4 letters:

| Answer | Blood | Same parser in TypeScript | `marked`, whole text each time |
|--:|--:|--:|--:|
| 2 KB | 1.3 ms | 1.5 ms | 34 ms |
| 8 KB | 6.2 ms | 6.1 ms | 510 ms |
| 20 KB | 20 ms | 16 ms | 3,100 ms |

Run it yourself with `npm run bench`.

## Tested with real answers

`test/answers/` holds answers from Claude Opus 5.6 and Molmo 3, in the pieces in which they came. The tests play them again and check two things: a streamed answer ends up the same as one that comes at once, and everyday Markdown gets the structure that `react-markdown` gives it. `test/streams/` holds whole streams with their tools, and the tests check what people see at the end. To record new ones, run `node bench/record.ts`. It asks both AIs and costs a few cents.

## Change it

```bash
npm run check
```

```bash
npm test
```

One test feeds 3,000 random Markdown texts to the engine and to the TypeScript parser in `bench/`, and compares them after every piece. Another cuts 4,000 random texts with JSX into pieces and checks that the result is always the same.

`npm run test:browser` plays the demo and the recorded streams in a real browser and checks it with axe.

After a change in `engine/`, run `npm run engine`. It needs Docker and the file `engine/Dockerfile` is made for computers with an ARM chip, such as newer Macs. Blood runs in a container without internet access.

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest. What changed is in [CHANGELOG.md](CHANGELOG.md).

## Licence

MIT. The engine contains code from Blood (`BLOOD-LICENSE.txt`) and may contain parts of the works that Blood names in `BLOOD-NOTICES.md`. The demo uses the font Hanken Grotesk (`demo/public/OFL.txt`).
