import { useId } from 'react'
import { classes, Hidden } from './shared.tsx'

export interface Source {
  title: string
  url: string
  /** The sentence the answer relies on. */
  quote?: string
}

/** Only these can be opened from an answer. Everything else is shown as text. */
export function safeUrl(url: string): string | undefined {
  try {
    const { protocol, href } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:' ? href : undefined
  } catch { return undefined }
}

function site(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

function SourceLink({ source }: { source: Source }) {
  const href = safeUrl(source.url)
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{source.title}<Hidden> (opens in a new tab)</Hidden></a>
    : <span>{source.title}</span>
}

/** The small number in an answer. It opens a note with the source. */
export function Cite({ number, source }: { number: number; source: Source }) {
  const id = useId()
  return (
    <>
      <button type="button" className="ai-cite" popoverTarget={id} aria-label={`Source ${number}: ${source.title}`}>{number}</button>
      <span id={id} popover="auto" role="group" aria-label={`Source ${number}`} className="ai-source-note">
        <SourceLink source={source} />
        <span className="ai-site">{site(source.url)}</span>
        {source.quote && <q>{source.quote}</q>}
      </span>
    </>
  )
}

export interface SourcesProps {
  /** In order: the first one is number 1 in the answer. */
  items: Source[]
  title?: string
  className?: string
}

/** The numbered list under an answer. */
export function Sources({ items, title = 'Sources', className }: SourcesProps) {
  const id = useId()
  if (items.length === 0) return null
  return (
    <section className={classes('ai-sources', className)} aria-labelledby={id}>
      <p id={id} className="ai-sources-title">{title}</p>
      <ol>
        {items.map((source, i) => (
          <li key={i}><SourceLink source={source} /> <span className="ai-site">{site(source.url)}</span></li>
        ))}
      </ol>
    </section>
  )
}
