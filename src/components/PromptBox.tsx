import {
  type ChangeEvent, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, type Ref, useId, useRef, useState,
} from 'react'
import { classes, Hidden, Icon, sends, StopIcon, touchOnly } from './shared.tsx'

export interface Message { text: string; files: File[] }

export interface PromptBoxProps {
  /** If it throws or rejects, the text and files come back. */
  onSend: (message: Message) => void | Promise<void>
  /** True while an answer is arriving. The send button becomes a stop button. */
  busy?: boolean
  onStop?: () => void
  /** Lets people send while `busy`. `onSend` runs at once: keep the message, and show it with `Queue`. */
  queue?: boolean
  /** Pass both to control the text yourself. */
  value?: string
  onValueChange?: (value: string) => void
  /** What files are allowed. Leave it out to take no files. */
  files?: { accept?: string; most?: number; largest?: number }
  label?: string
  placeholder?: string
  ref?: Ref<HTMLTextAreaElement>
  className?: string
}

export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const [n, unit] = bytes < 999_500 ? [bytes / 1000, 'KB'] : [bytes / 1_000_000, 'MB']
  return `${n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)} ${unit}`
}

/** The `accept` rule of file inputs, which browsers ignore for dropped and pasted files. */
export function accepts(file: File, accept: string): boolean {
  const rules = accept.split(',').map(r => r.trim().toLowerCase()).filter(Boolean)
  const name = file.name.toLowerCase(), type = file.type.toLowerCase()
  return rules.length === 0 || rules.some(r =>
    r.startsWith('.') ? name.endsWith(r) : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : type === r)
}

/** Where people write to the AI. */
export function PromptBox({
  onSend, busy = false, onStop, queue = false, value, onValueChange, files: allowed, label = 'Message', placeholder = 'Write a message', ref, className,
}: PromptBoxProps) {
  const id = useId()
  const [own, setOwn] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [problem, setProblem] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const text = value ?? own
  const latest = useRef(text)
  latest.current = text
  const written = text.trim() !== '' || files.length > 0
  const canSend = written && (!busy || queue)

  function change(next: string) {
    latest.current = next
    setOwn(next)
    onValueChange?.(next)
  }

  function add(more: File[]) {
    if (!allowed || more.length === 0) return
    const { accept = '', most = Infinity, largest = Infinity } = allowed
    const wrong = more.filter(f => !accepts(f, accept))
    const large = more.filter(f => !wrong.includes(f) && f.size > largest)
    const good = more.filter(f => !wrong.includes(f) && !large.includes(f))
    const room = Math.max(0, most - files.length)
    setFiles([...files, ...good.slice(0, room)])
    const names = (list: File[]) => list.map(f => f.name).join(', ')
    setProblem([
      wrong.length > 0 && `This kind of file can’t be used: ${names(wrong)}.`,
      large.length > 0 && `Larger than ${fileSize(largest)}: ${names(large)}.`,
      good.length > room && `Only ${most} file${most === 1 ? '' : 's'} at a time. Not added: ${names(good.slice(room))}.`,
    ].filter(Boolean).join(' '))
  }

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (!canSend) return
    const message = { text: text.trim(), files }
    // The send button may turn into something else. On phones, focus would open the keyboard.
    if (event && !touchOnly()) (event.currentTarget as HTMLFormElement).querySelector('textarea')?.focus()
    change('')
    setFiles([])
    setProblem('')
    try {
      await onSend(message)
    } catch {
      // Keep what was written since, if there is anything.
      if (latest.current === '') change(message.text)
      setFiles(now => (now.length === 0 ? message.files : now))
      setProblem('Your message was not sent.')
    }
  }

  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape' && busy && onStop) { event.preventDefault(); onStop(); return }
    if (!sends(event)) return
    event.preventDefault()
    void send()
  }

  const drop = allowed && {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(false) },
    onDrop: (e: DragEvent) => { if (e.dataTransfer.files.length > 0) { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) } },
  }

  return (
    <form className={classes('ai-prompt', over && 'ai-over', className)} onSubmit={send} {...drop}>
      {files.length > 0 && (
        <ul className="ai-files" aria-label="Files to send">
          {files.map((file, i) => (
            <li key={i}>
              <Icon name="file" /><span className="ai-file-name">{file.name}</span><span className="ai-time">{fileSize(file.size)}</span>
              <button type="button" className="ai-quiet" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter(f => f !== file))}>
                <Icon name="cross" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={id} className="ai-hidden">{label}</label>
      <textarea
        id={id} ref={ref} rows={1} value={text} placeholder={placeholder} aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => change(e.target.value)}
        onKeyDown={key}
        onPaste={(e: ClipboardEvent) => { if (allowed && e.clipboardData.files.length > 0) { e.preventDefault(); add([...e.clipboardData.files]) } }}
      />
      <div className="ai-prompt-buttons">
        {allowed && (
          <>
            <input
              ref={picker} type="file" hidden multiple={allowed.most !== 1} accept={allowed.accept}
              onChange={e => { add([...(e.target.files ?? [])]); e.target.value = '' }}
            />
            <button type="button" className="ai-round" onClick={() => picker.current?.click()}><Icon name="attach" /><Hidden>Add files</Hidden></button>
          </>
        )}
        {busy && onStop && (
          <button key="stop" type="button" className={classes('ai-round', !(queue && written) && 'ai-main')} onClick={onStop}>
            <StopIcon /><Hidden>Stop the answer</Hidden>
          </button>
        )}
        {!(busy && onStop && !(queue && written)) && (
          <button key="send" type="submit" className="ai-round ai-main" aria-disabled={!canSend}>
            <Icon name="send" /><Hidden>{busy && queue ? 'Send after this answer' : 'Send'}</Hidden>
          </button>
        )}
      </div>
      <p id={`${id}-problem`} role="alert" className="ai-problem">{problem}</p>
    </form>
  )
}
