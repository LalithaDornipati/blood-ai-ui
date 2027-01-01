export { Assistant, type AssistantProps } from './components/Assistant.tsx'
export { type Ask, type Chat, type Turn, useChat } from './stream/useChat.ts'
export { type Answer, type AnswerPart, type Problem, readAnswer, type ToolPart } from './stream/answer.ts'
export type { AnswerSource } from './stream/frames.ts'
export { PromptBox, type Message, type PromptBoxProps } from './components/PromptBox.tsx'
export { Markdown, StreamingAnswer, type Components, type Formula, type MarkdownProps, type StreamingAnswerProps } from './components/StreamingAnswer.tsx'
export {
  ErrorNotice, Thinking, ToolCall, ToolGroup, type ErrorNoticeProps, type ThinkingProps, type ToolCallProps, type ToolGroupProps,
} from './components/Activity.tsx'
export { Approval, type ApprovalProps } from './components/Approval.tsx'
export { Sources, type Source, type SourcesProps } from './components/Sources.tsx'
export { CodeBlock, CodeChanges, type CodeBlockProps, type CodeChangesProps } from './components/Code.tsx'
export { LineChart, BarChart, readPatch, type Patch, type Readings } from './components/Views.tsx'
export { MessageActions, type MessageActionsProps, type Rating } from './components/MessageActions.tsx'
export { UserMessage, type UserMessageProps } from './components/UserMessage.tsx'
export { Plan, Queue, type PlanProps, type PlanStep, type QueuedMessage, type QueueProps } from './components/Work.tsx'
export { useFollow, type FollowOptions } from './components/useFollow.ts'
export {
  compareLines, engineState, highlight, JsxStream, loadEngine, MarkdownStream, type Change, type Colour, type Token,
} from './engine/engine.ts'
export type { Align, Block, Node, Series, View } from './engine/ops.ts'
export type { Data } from './engine/jsx.ts'
