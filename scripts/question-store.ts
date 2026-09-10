import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { generateQuestionCatalog } from './generate-questions'
import {
  type ContentQuestion,
  contentQuestionSchema,
  normalizeContentQuestion,
  type QuestionCategoryKey,
  questionCategories,
  questionContentRoot,
} from './question-content'
import { createUuidV7 } from './question-identity'

export interface ManagedQuestion extends ContentQuestion {
  category: QuestionCategoryKey
}

type QuestionFiles = Record<QuestionCategoryKey, ContentQuestion[]>
type QuestionMutation = Omit<ContentQuestion, 'id'> & { category: QuestionCategoryKey }

const categoryEntries = Object.entries(questionCategories) as Array<[QuestionCategoryKey, string]>
const categoryKeys = categoryEntries.map(([key]) => key)
const mutationSchema = contentQuestionSchema.omit({ id: true })

function categoryPath(category: QuestionCategoryKey) {
  return path.join(questionContentRoot, `${category}.json`)
}

function parseMutation(input: unknown): QuestionMutation {
  if (!input || typeof input !== 'object' || !('category' in input)) {
    throw new Error('缺少岗位')
  }

  const { category, ...draft } = input
  if (typeof category !== 'string' || !Object.hasOwn(questionCategories, category)) {
    throw new Error('岗位无效')
  }

  return {
    category: category as QuestionCategoryKey,
    ...mutationSchema.parse(draft),
  }
}

function stringifyValue(value: unknown) {
  return Array.isArray(value)
    ? `[${value.map((item) => JSON.stringify(item)).join(', ')}]`
    : JSON.stringify(value)
}

function serializeQuestions(questions: ContentQuestion[]) {
  const contents = questions
    .map((question) => {
      const fields: Array<[string, unknown]> = [
        ['id', question.id],
        ['ref', question.ref],
        ...(question.aliases?.length ? [['aliases', question.aliases] as [string, unknown]] : []),
        ['module', question.module],
        ['difficulty', question.difficulty],
        ['title', question.title],
        ['tags', question.tags],
        ...(question.source ? [['source', question.source] as [string, unknown]] : []),
      ]

      return `  {\n${fields.map(([key, value]) => `    ${JSON.stringify(key)}: ${stringifyValue(value)}`).join(',\n')}\n  }`
    })
    .join(',\n')

  return `[\n${contents}\n]\n`
}

async function readQuestionFiles(): Promise<QuestionFiles> {
  const files = await Promise.all(
    categoryKeys.map(async (category) => {
      const filePath = categoryPath(category)
      const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown
      const parsed = contentQuestionSchema.array().safeParse(raw)
      if (!parsed.success) throw new Error(`${filePath} 校验失败：${parsed.error.message}`)
      return [category, parsed.data.map(normalizeContentQuestion)] as const
    }),
  )

  return Object.fromEntries(files) as QuestionFiles
}

function assertUniqueQuestions(files: QuestionFiles) {
  const ids = new Set<string>()
  const refs = new Set<string>()
  const slugs = new Set<string>()

  for (const category of categoryKeys) {
    for (const question of files[category]) {
      if (ids.has(question.id)) throw new Error(`重复 UUID：${question.id}`)
      if (refs.has(question.ref)) throw new Error(`重复题号：${question.ref}`)
      for (const publicPath of [question.ref, ...(question.aliases ?? [])]) {
        if (slugs.has(publicPath)) throw new Error(`重复链接：${publicPath}`)
        slugs.add(publicPath)
      }
      ids.add(question.id)
      refs.add(question.ref)
    }
  }
}

async function saveQuestionFiles(files: QuestionFiles, changedCategories: QuestionCategoryKey[]) {
  assertUniqueQuestions(files)
  await Promise.all(
    [...new Set(changedCategories)].map((category) =>
      writeFile(categoryPath(category), serializeQuestions(files[category])),
    ),
  )
  await generateQuestionCatalog()
}

export async function listManagedQuestions(): Promise<ManagedQuestion[]> {
  const files = await readQuestionFiles()
  return categoryKeys.flatMap((category) =>
    files[category].map((question) => ({ ...question, category })),
  )
}

export async function createManagedQuestion(input: unknown): Promise<ManagedQuestion> {
  const files = await readQuestionFiles()
  const mutation = parseMutation(input)
  const { category, ...draft } = mutation
  const question = normalizeContentQuestion(
    contentQuestionSchema.parse({ id: createUuidV7(), ...draft }),
  )

  files[category].push(question)
  await saveQuestionFiles(files, [category])
  return { ...question, category }
}

export async function updateManagedQuestion(id: string, input: unknown): Promise<ManagedQuestion> {
  const files = await readQuestionFiles()
  const mutation = parseMutation(input)
  const { category, ...draft } = mutation
  const current = listManagedQuestionsFromFiles(files).find((question) => question.id === id)
  if (!current) throw new Error('题目不存在')

  const question = normalizeContentQuestion(
    contentQuestionSchema.parse({
      id: current.id,
      ...draft,
      aliases: [
        ...(current.aliases ?? []),
        ...(draft.aliases ?? []),
        ...(draft.ref === current.ref ? [] : [current.ref]),
      ],
    }),
  )

  const currentIndex = files[current.category].findIndex((item) => item.id === current.id)
  if (category === current.category) {
    files[current.category][currentIndex] = question
  } else {
    files[current.category].splice(currentIndex, 1)
    files[category].push(question)
  }

  await saveQuestionFiles(files, [current.category, category])
  return { ...question, category }
}

function listManagedQuestionsFromFiles(files: QuestionFiles): ManagedQuestion[] {
  return categoryKeys.flatMap((category) =>
    files[category].map((question) => ({ ...question, category })),
  )
}
