# Contributing

Bug reports, questions and changes are welcome. For anything larger than a small fix, please open an issue
first, so we can agree on the idea before you spend time on it. Report security problems in private, as
described in [SECURITY.md](SECURITY.md).

## Set up

You need Node 26.

```bash
npm ci
npm run dev
```

| Command | What it does |
|:--|:--|
| `npm run check` | Checks the types |
| `npm test` | Tests the components and the engine |
| `npm run test:browser` | Opens the demo in Chrome and searches for accessibility problems. In the checks on GitHub also in Firefox and WebKit |
| `npm run bench` | Times the engine |
| `npm run engine` | Tests and builds the engine. Only needed after a change in `engine/`. Needs Docker on an ARM computer, such as a newer Mac |

## Making a change

- Add a test that fails without your change.
- Look at it in light and dark, on a narrow screen, and use it with only the keyboard. See
  [ACCESSIBILITY.md](ACCESSIBILITY.md).
- Text from an AI is untrusted. Never put it into the page as HTML.
- No new dependencies in the package. Tools for development are fine.
- `src/engine/wasm.ts` is made by `npm run engine`. Do not edit it by hand.
- If you claim that something is faster, show the timings from before and after.
- Do not copy code from a project unless its licence allows it.
- Describe changes that users notice in [CHANGELOG.md](CHANGELOG.md).

[docs/design.md](docs/design.md) says why things are the way they are.

By contributing you agree that your work is released under the [MIT License](LICENSE). Everyone taking part
follows the [code of conduct](CODE_OF_CONDUCT.md).

## Releasing

Set the version in `package.json`, move the changelog entries under it, and merge. Then push a tag such as
`v0.2.0`. GitHub builds the package and creates the release.
