/** A piece of a typical answer. The timings repeat it until the text is long enough. */
export const PART = `## Why the export breaks

Excel reads the file with the **wrong character set**. The export writes UTF-8, where \`ü\` takes two bytes [1]:

| Letter | Bytes | Shown |
|:--|:--|--:|
| ü | \`C3 BC\` | Ã¼ |
| ß | \`C3 9F\` | ÃŸ |

1. Start the file with a **byte order mark**, see [the guide](https://example.com/guide).
2. End lines with \`\\r\\n\`.
   - Older versions of Excel need it.
   - Newer ones *don't mind*.

\`\`\`ts
const BOM = '\\uFEFF'
export const toCsv = (rows: string[][]) =>
  new Blob([BOM + rows.map(r => r.join(';')).join('\\r\\n')])
\`\`\`

> The data itself stays the same. Only the first three bytes are new.

`
