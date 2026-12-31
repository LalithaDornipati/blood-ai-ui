# Security

This library shows text from an AI in your page. It is a young project with an engine written in Blood, a
language that is itself in early development.

## Reporting a problem

Please do not open a public issue. Open the repository's **Security** tab and choose **Report a
vulnerability**. This is a spare-time project, so there is no reward and no promised time for an answer or a
fix. You will be named in the changelog if you like.

Only the newest version gets fixes.

## What counts

Everything in an answer is treated as untrusted. A way around one of these is a security problem:

- Running code, or adding HTML to the page, from the text of an answer
- Passing anything but plain data to a component: functions, `ref`, event handlers, `dangerouslySetInnerHTML`
- Opening an address other than `https`, `http` or `mailto`
- Loading a picture or anything else from another server without a click
- Making the page hang with a short text

What your own component does with the data it gets is up to you. Check it as you would check a form.

## Check what you install

`src/engine/wasm.ts` holds the compiled engine. Every change is built again from `engine/` in the checks, and
they fail if the result differs by a single byte. Each release is built by GitHub and carries a signed proof:

```bash
gh attestation verify blood-ai-ui-0.1.0.tgz --repo LalithaDornipati/blood-ai-ui
```
