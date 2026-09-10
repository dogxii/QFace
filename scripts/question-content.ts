import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { uuidV7Pattern } from './question-identity'

export const questionCategories = {
  frontend: '前端',
  'ai-agent': 'AI Agent',
  golang: 'Golang',
  java: 'Java',
} as const

export type QuestionCategoryKey = keyof typeof questionCategories

export const publicSegmentPattern = /^[a-z0-9][a-z0-9-]{1,63}$/i
const publicSegmentSchema = z.string().trim().toLowerCase().regex(publicSegmentPattern)

export const contentQuestionSchema = z
  .object({
    id: z.string().trim().regex(uuidV7Pattern, '必须是 UUIDv7'),
    ref: publicSegmentSchema,
    aliases: z.array(publicSegmentSchema).optional(),
    module: z.string().trim().min(1),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    title: z.string().trim().min(1),
    tags: z.array(z.string()),
    source: z.string().trim().min(1).optional(),
  })
  .strict()

export type ContentQuestion = z.infer<typeof contentQuestionSchema>

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const questionContentRoot = path.join(workspaceRoot, 'content/questions')

export function normalizeContentQuestion(question: ContentQuestion): ContentQuestion {
  const aliases = [...new Set(question.aliases ?? [])].filter((alias) => alias !== question.ref)

  return {
    id: question.id,
    ref: question.ref,
    ...(aliases.length ? { aliases } : {}),
    module: question.module,
    difficulty: question.difficulty,
    title: question.title,
    tags: [...new Set(question.tags.map((tag) => tag.trim()).filter(Boolean))],
    ...(question.source ? { source: question.source } : {}),
  }
}
