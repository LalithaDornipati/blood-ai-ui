/** What a reader sees, without the class names and wrappers that differ between libraries. */
export function outline(root: Element): string {
  const out: string[] = []
  const text = (s: string) => s.replace(/\s+/g, ' ')
  function walk(element: Element, depth: number) {
    for (const node of element.childNodes) {
      if (node.nodeType === 3) { if (node.textContent!.trim()) out.push(`${' '.repeat(depth)}“${text(node.textContent!)}”`); continue }
      const child = node as Element
      const tag = child.localName
      if (child.matches('.ai-hidden, input[type=checkbox]')) continue
      if (tag === 'div' || tag === 'span' || (tag === 'p' && element.localName === 'li')) { walk(child, depth); continue }
      const align = (child as HTMLElement).style?.textAlign
      const details = tag === 'a' ? ` ${child.getAttribute('href')}` : tag === 'ol' ? ` ${child.getAttribute('start') ?? 1}` : align ? ` ${align}` : ''
      out.push(`${' '.repeat(depth)}${tag}${details}`)
      if (tag === 'pre') out.push(child.textContent!)
      else walk(child, depth + 1)
    }
  }
  walk(root, 0)
  // Pieces of text next to each other are one text.
  return out.join('\n').replace(/”\n *“/g, '')
}
