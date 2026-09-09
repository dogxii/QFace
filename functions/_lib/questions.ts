import catalogJson from '../../src/generated/questions.json'
import type { QuestionCatalog } from '../../src/types/question'

const catalog = catalogJson as QuestionCatalog
const questionIds = new Set(catalog.questions.map((question) => question.id))
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function error(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export function isKnownQuestionId(value: unknown) {
  return typeof value === 'string' && questionIds.has(value.trim().toLowerCase())
}

export function cleanQuestionId(value: unknown) {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!uuidV7Pattern.test(id)) throw error('Invalid question id', 400)
  if (!isKnownQuestionId(id)) throw error('Question not found', 404)
  return id
}

export function isExperienceCommentSourceId(value: string) {
  return /^exp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function cleanCommentSourceId(value: unknown) {
  const sourceId = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (isExperienceCommentSourceId(sourceId)) return sourceId
  return cleanQuestionId(sourceId)
}
