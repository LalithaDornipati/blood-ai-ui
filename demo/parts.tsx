import { type ReactNode, useId, useState } from 'react'

/** The components of the live page. The AI knows them from the prompt in ask.ts and puts them into its answers. */

function Note({ title, children }: { title?: string; children?: ReactNode }) {
  return <aside className="hint">{title && <strong>{title}</strong>}{children}</aside>
}

function Quiz({ question, options, answer, why }: { question: string; options: string[]; answer: number; why?: string }) {
  const [picked, setPicked] = useState<number>()
  const name = useId()
  return (
    <fieldset className="quiz">
      <legend>{question}</legend>
      {options.map((option, i) => (
        <label key={i} className={picked === undefined ? '' : i === answer ? 'right' : i === picked ? 'wrong' : ''}>
          <input type="radio" name={name} checked={picked === i} onChange={() => setPicked(i)} /> {option}
        </label>
      ))}
      <p role="status">{picked !== undefined && <><strong>{picked === answer ? 'Right.' : 'Not quite.'}</strong> {picked === answer ? why : 'Try another one.'}</>}</p>
    </fieldset>
  )
}

export const parts = { Note, Quiz }
