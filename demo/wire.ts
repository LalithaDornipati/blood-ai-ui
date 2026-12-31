/** What live.tsx sends to its server. The answer is the stream of the AI itself. */

/** Which AI answers: Claude over the internet, or a model that runs on this computer with Ollama. */
export type Service = 'claude' | 'local'
export type Format = 'markdown' | 'jsx'
export interface Said { role: 'user' | 'assistant'; text: string }
export interface Question { service: Service; format: Format; turns: Said[] }
/** Somebody's answer to a tool that asked first. */
export interface Decision { id: string; allowed: boolean }
