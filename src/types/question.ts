export const categories = ['前端', 'AI Agent', 'Golang', 'Java'] as const

export type QuestionCategory = (typeof categories)[number]
export type QuestionDifficulty = 1 | 2 | 3

export interface Question {
  /** Immutable UUIDv7. Persisted user data must reference this field. */
  id: string
  /** Human-readable question code, intended for display only. */
  ref: string
  /** Public URL segment. It can change without changing the question identity. */
  slug: string
  /** Previous public URL segments that should continue resolving to this question. */
  aliases?: string[]
  category: QuestionCategory
  module: string
  difficulty: QuestionDifficulty
  title: string
  tags: string[]
  source?: string
  contentHash: string
}

export interface QuestionCatalog {
  source: 'iface'
  sourceVersion: string
  /** Fingerprint of the published catalog. Used to isolate cache entries across catalog releases. */
  catalogVersion: string
  count: number
  categories: Array<{ name: QuestionCategory; count: number }>
  questions: Question[]
}
