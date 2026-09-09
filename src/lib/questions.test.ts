import { describe, expect, it } from 'vitest'
import {
  allQuestions,
  filterQuestions,
  getQuestion,
  getQuestionBySlug,
  questionCatalog,
} from './questions'

describe('generated iFace catalog', () => {
  it('contains the expected unique question set', () => {
    expect(questionCatalog.count).toBe(allQuestions.length)
    expect(new Set(allQuestions.map((question) => question.id)).size).toBe(allQuestions.length)
    expect(new Set(allQuestions.map((question) => question.ref)).size).toBe(allQuestions.length)
    expect(new Set(allQuestions.map((question) => question.slug)).size).toBe(allQuestions.length)
  })

  it('never exposes the source AI answer', () => {
    for (const question of allQuestions) {
      expect(question).not.toHaveProperty('answer')
    }
  })

  it('looks up and filters real questions', () => {
    const [agentQuestion] = allQuestions.filter((question) => question.ref === 'agent-001')
    expect(agentQuestion).toBeDefined()
    expect(getQuestion(agentQuestion.id)?.title).toContain('AI Agent')
    expect(getQuestionBySlug(agentQuestion.slug)?.id).toBe(agentQuestion.id)
    expect(filterQuestions({ category: 'AI Agent' })).toHaveLength(280)
    expect(filterQuestions({ query: 'Planning' }).length).toBeGreaterThan(0)
    expect(filterQuestions({ category: '前端', difficulty: 1 }).length).toBeGreaterThan(0)
  })
})
