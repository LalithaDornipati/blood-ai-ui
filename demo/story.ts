import type { Source } from '../src/index.ts'

export const QUESTION = 'Our CSV export opens in Excel with “MÃ¼ller” instead of “Müller”. Why, and can you fix it?'

export const BEFORE = `export function toCsv(rows: string[][]): Blob {
  const lines = rows.map(row => row.map(quote).join(';'))
  return new Blob([lines.join('\\n')], { type: 'text/csv' })
}

function quote(cell: string): string {
  return /[";\\n]/.test(cell) ? \`"\${cell.replaceAll('"', '""')}"\` : cell
}
`

export const AFTER = `/** Tells Excel that the file is UTF-8. */
const BOM = '\\uFEFF'

export function toCsv(rows: string[][]): Blob {
  const lines = rows.map(row => row.map(quote).join(';'))
  return new Blob([BOM + lines.join('\\r\\n')], { type: 'text/csv;charset=utf-8' })
}

function quote(cell: string): string {
  return /[";\\n]/.test(cell) ? \`"\${cell.replaceAll('"', '""')}"\` : cell
}
`

export const SOURCES: Source[] = [
  {
    title: 'Opening CSV UTF-8 files correctly in Excel',
    url: 'https://support.microsoft.com/en-us/excel/opening-csv-utf-8-files-correctly-in-excel',
  },
  {
    title: 'RFC 4180: Common Format for CSV Files',
    url: 'https://www.rfc-editor.org/rfc/rfc4180',
    quote: 'Each record is located on a separate line, delimited by a line break (CRLF).',
  },
]

export const THOUGHTS = [
  '“Ã¼” is a typical sign of UTF-8 text that was read as Windows-1252.',
  'The export is probably fine and Excel guesses wrong. The code will show it.',
  'If so, a mark at the start of the file is enough. The data stays the same.',
]

export const CAUSE = `Your data is fine. **Excel reads the file with the wrong character set.**

The export writes UTF-8, where \`ü\` takes two bytes. Without a hint, Excel can read each byte as its own character:

| Letter | Bytes in the file | What Excel shows |
|:--|:--|:--|
| ü | \`C3 BC\` | Ã¼ |
| ß | \`C3 9F\` | ÃŸ |
| é | \`C3 A9\` | Ã© |

Two small changes in \`src/export.ts\` fix it:

1. Start the file with a **byte order mark**. Excel then knows that it is UTF-8 [1].
2. End lines with \`\\r\\n\`, as the CSV format describes [2].
`

export const NO_START = `npm error code ETIMEDOUT
npm error network request to https://registry.npmjs.org/vitest failed`

export const TEST_OUTPUT = `toCsv
  ok      joins cells with a semicolon
  ok      puts quotes around cells with a semicolon
  ok      keeps umlauts
  failed  starts with the header row

  expected the file to start with "Name;City"
  but it starts with "\\uFEFFName;City"`

export const TEST_PASSED = `toCsv
  ok      joins cells with a semicolon
  ok      puts quotes around cells with a semicolon
  ok      keeps umlauts
  ok      starts with the mark and the header row`

export const TEST_BEFORE = `it('starts with the header row', async () => {
  const bytes = Buffer.from(await toCsv([['Name', 'City']]).arrayBuffer())
  expect(bytes.toString()).toMatch(/^Name;City/)
})
`

export const TEST_AFTER = `it('starts with the mark and the header row', async () => {
  const bytes = Buffer.from(await toCsv([['Name', 'City']]).arrayBuffer())
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  expect(bytes.subarray(3).toString()).toBe('Name;City')
})
`

export const PLAN = ['Find out why', 'Change the export', 'Run the tests', 'Update the test']

export const RESULT = `The file now says that it is UTF-8. One test fails, and that is **because of the fix**: it still expects the header as the very first character.

The new version of the test checks both, first the mark and then the header.
`

export const FINAL = `All 4 tests pass. New exports show **Müller** in Excel.

- [x] Mark and line ends added
- [x] Test updated
- [ ] Open one new file in Excel

The last step is yours, because I can’t open Excel here. Files that you exported before are still wrong, so export them again.
`

export const FINAL_AGAIN = `Fixed: new exports show **Müller** in Excel, and all 4 tests pass.

Please open one new file in Excel to be sure, and export your old files again.
`

export const CHECK = 'How can I check the file myself?'

export const CHECK_ANSWER = `You can check it without Excel. The file must start with three special bytes: **EF BB BF**.

### On a Mac or Linux

\`\`\`sh
head -c 3 export.csv | xxd
\`\`\`

You should see \`efbb bf\`. These are the first bytes of the new file:

<Bytes hex={['EF', 'BB', 'BF', '4E', '61', '6D', '65', '3B']} mark={3} />

If you see \`4e61 6d\`, the file starts directly with “Nam” and the mark is missing.

### On Windows

Open the file in Notepad. The bar at the bottom should say **UTF-8 with BOM**.

### What other programs do with the mark

| Program | What happens |
|:--|:--|
| Excel | It reads the file as UTF-8 |
| Python | Use \`encoding='utf-8-sig'\`, or the first column name starts with \`\\ufeff\` |
| JavaScript | \`Blob.text()\` and \`TextDecoder\` remove it for you |

### Before you send the file to someone

1. Open it in Excel with a double-click.
2. Look for a name with an umlaut, such as Müller.
3. Look at a cell with a semicolon in the text. It must still be one cell.
`

/** The same as JSX, to show that an AI can write that too. */
export const CHECK_AGAIN = `<p>Look at the <strong>first three bytes</strong> of the file:</p>
<CodeBlock language="sh">{\`head -c 3 export.csv | xxd\`}</CodeBlock>
<Bytes hex={['EF', 'BB', 'BF']} mark={3} />
<p>If you see them, Excel reads the file correctly. On Windows, open it in Notepad. The bar at the bottom should say <strong>UTF-8 with BOM</strong>.</p>
`

export const DENIED = 'All right, I changed nothing. The two changes are above if you want to make them yourself.'

export const DENIED_TEST = 'All right, the test stays as it is. It will fail until someone updates it. The fix in `src/export.ts` is in place.'

export const UNKNOWN = `The answers in this demo are prepared, and it knows only two questions:

1. ${QUESTION}
2. ${CHECK}`
