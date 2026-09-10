export type ContentAdminCategory = 'frontend' | 'ai-agent' | 'golang' | 'java'

export interface ContentAdminQuestion {
  id: string
  ref: string
  aliases?: string[]
  category: ContentAdminCategory
  module: string
  difficulty: 1 | 2 | 3
  title: string
  tags: string[]
  source?: string
}

export type ContentAdminQuestionInput = Omit<ContentAdminQuestion, 'id'>

async function parseResponse<T>(response: Response) {
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? '题库操作失败')
  return body
}

export async function getContentAdminQuestions() {
  return parseResponse<{ questions: ContentAdminQuestion[] }>(
    await fetch('/__content-admin/questions', { cache: 'no-store' }),
  )
}

export async function createContentAdminQuestion(input: ContentAdminQuestionInput) {
  return parseResponse<{ question: ContentAdminQuestion }>(
    await fetch('/__content-admin/questions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    }),
  )
}

export async function updateContentAdminQuestion(id: string, input: ContentAdminQuestionInput) {
  return parseResponse<{ question: ContentAdminQuestion }>(
    await fetch(`/__content-admin/questions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    }),
  )
}
