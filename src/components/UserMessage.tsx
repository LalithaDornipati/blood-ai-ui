import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { Bar, classes, Hidden, IconButton, sends, Versions, type VersionProps } from './shared.tsx'

export interface UserMessageProps extends VersionProps {
  text: string
  /** Names of the files that were sent with it. */
  files?: string[]
  /**
   * Shows the edit button. Ask the AI again with the new text and add it as a version, so that the
   * old message keeps its answers. If it throws or rejects, the field stays open with the text.
   * Leave it out while an answer is arriving.
   */
  onEdit?: (text: string) => void | Promise<void>
  /** Says under the field what happens to the old message. */
  editNote?: string
  className?: string
}

/** What the person wrote. It can be changed and asked again. */
export function UserMessage({
  text, files = [], onEdit, editNote = 'The old message and its answers are kept.', versions = 1, version = 0, onVersionChange, className,
}: UserMessageProps) {
  const id = useId()
  const [draft, setDraft] = useState<string>()
  const [waiting, setWaiting] = useState(false)
  const [failed, setFailed] = useState(false)
  const whole = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), pencil = useRef<HTMLButtonElement>(null)
  const editing = draft !== undefined
  const was = useRef(false)

  // The keyboard goes into the field and comes back afterwards.
  useEffect(() => {
    if (editing) {
      field.current!.focus()
      field.current!.setSelectionRange(field.current!.value.length, field.current!.value.length)
    } else if (was.current) (pencil.current ?? whole.current)!.focus()
    was.current = editing
  }, [editing])

  async function send() {
    const next = draft!.trim()
    if (waiting || next === '') return
    setWaiting(true)
    setFailed(false)
    try {
      await onEdit!(next)
      setDraft(undefined)
    } catch { setFailed(true) } finally { setWaiting(false) }
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); setDraft(undefined); setFailed(false) }
    else if (sends(event)) { event.preventDefault(); void send() }
  }

  return (
    <div ref={whole} tabIndex={-1} className={classes('ai-user', editing && 'ai-editing', className)}>
      {editing ? (
        <form onSubmit={e => { e.preventDefault(); void send() }}>
          <label htmlFor={id} className="ai-hidden">Edit your message</label>
          <textarea
            ref={field} id={id} rows={1} value={draft} aria-describedby={`${id}-note`}
            onChange={e => setDraft(e.target.value)} onKeyDown={key}
          />
          <p id={`${id}-note`} className="ai-note">{editNote}</p>
          <div className="ai-buttons">
            <button type="submit" className="ai-button ai-main" aria-disabled={waiting || draft.trim() === ''}>Send</button>
            <button type="button" className="ai-button" onClick={() => { setDraft(undefined); setFailed(false) }}>Cancel</button>
            {failed && <span role="alert">Your message was not sent.</span>}
          </div>
        </form>
      ) : (
        <>
          <div className="ai-user-text">
            <Hidden>You: </Hidden>{text}
            {files.length > 0 && <small><Hidden>Files: </Hidden>{files.join(', ')}</small>}
          </div>
          {(onEdit || (versions > 1 && onVersionChange)) && (
            <Bar label="Your message">
              <Versions versions={versions} version={version} {...(onVersionChange && { onVersionChange })} />
              {onEdit && <IconButton ref={pencil} icon="edit" label="Edit message" onClick={() => setDraft(text)} />}
            </Bar>
          )}
        </>
      )}
    </div>
  )
}
