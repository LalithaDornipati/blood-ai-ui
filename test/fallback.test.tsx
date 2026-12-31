import { render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CodeBlock, CodeChanges, StreamingAnswer, engineState } from '../src/index.ts'

it('shows plain text when the engine is not allowed to start', async () => {
  vi.spyOn(WebAssembly, 'compile').mockRejectedValue(new Error('blocked by the page rules'))
  const { container } = render(
    <>
      <StreamingAnswer text="**All** of it" />
      <CodeBlock code="let a = 1" language="ts" />
      <CodeChanges before="old" after="new" name="a.ts" />
    </>,
  )
  await waitFor(() => expect(engineState()).toBe('failed'))
  expect(container.textContent).toContain('**All** of it')
  expect(container.textContent).toContain('let a = 1')
  expect(container.textContent).toContain('new')
})
