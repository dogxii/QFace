import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  contentQuestionSchema,
  normalizeContentQuestion,
  questionCategories,
  questionContentRoot,
} from './question-content'

interface GeneratedQuestion {
  id: string
  ref: string
  slug: string
  aliases?: string[]
  category: string
  module: string
  difficulty: 1 | 2 | 3
  title: string
  tags: string[]
  source?: string
  contentHash: string
}

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = path.join(workspaceRoot, 'src/generated/questions.json')

function hashQuestion(question: Omit<GeneratedQuestion, 'contentHash'>) {
  return createHash('sha256').update(JSON.stringify(question)).digest('hex')
}

async function loadQuestions() {
  const files = (await readdir(questionContentRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort()
  const expectedCategories = new Set(Object.keys(questionCategories))
  const foundCategories = new Set<string>()
  const ids = new Set<string>()
  const refs = new Set<string>()
  const slugs = new Set<string>()
  const questions: GeneratedQuestion[] = []

  for (const file of files) {
    const categoryKey = path.basename(file, '.json')
    const category = questionCategories[categoryKey as keyof typeof questionCategories]
    if (!category) throw new Error(`未识别的题库分类文件：${file}`)
    foundCategories.add(categoryKey)

    const filePath = path.join(questionContentRoot, file)
    const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown
    const parsed = contentQuestionSchema.array().safeParse(raw)
    if (!parsed.success) {
      throw new Error(`${filePath} 校验失败：${parsed.error.message}`)
    }

    for (const item of parsed.data) {
      const question = normalizeContentQuestion(item)

      if (ids.has(question.id)) throw new Error(`发现重复题目 UUID：${question.id}`)
      if (refs.has(question.ref)) throw new Error(`发现重复展示题号：${question.ref}`)
      const paths = [question.ref, ...(question.aliases ?? [])]
      for (const publicPath of paths) {
        if (slugs.has(publicPath)) throw new Error(`发现重复题目链接：${publicPath}`)
        slugs.add(publicPath)
      }
      ids.add(question.id)
      refs.add(question.ref)

      const publicQuestion = {
        id: question.id,
        ref: question.ref,
        slug: question.ref,
        ...(question.aliases?.length ? { aliases: question.aliases } : {}),
        category,
        module: question.module,
        difficulty: question.difficulty,
        title: question.title,
        tags: question.tags,
        ...(question.source ? { source: question.source } : {}),
      }
      questions.push({ ...publicQuestion, contentHash: hashQuestion(publicQuestion) })
    }
  }

  for (const category of expectedCategories) {
    if (!foundCategories.has(category)) throw new Error(`缺少题库分类文件：${category}.json`)
  }

  return questions
}

function serialize(questions: GeneratedQuestion[]) {
  const categories = Object.values(questionCategories).map((name) => ({
    name,
    count: questions.filter((question) => question.category === name).length,
  }))
  // Keep CDN and browser caches isolated when an immutable ID, route, or question changes.
  // `contentHash` already fingerprints the public question payload without its own hash field.
  const catalogVersion = createHash('sha256')
    .update(
      JSON.stringify(
        questions.map(({ id, ref, slug, aliases, contentHash }) => ({
          id,
          ref,
          slug,
          aliases,
          contentHash,
        })),
      ),
    )
    .digest('hex')
    .slice(0, 16)

  return `${JSON.stringify(
    {
      source: 'iface',
      sourceVersion: '0.19.0',
      catalogVersion,
      count: questions.length,
      categories,
      questions,
    },
    null,
    2,
  )}\n`
}

export async function generateQuestionCatalog(check = false) {
  const questions = await loadQuestions()
  const generated = serialize(questions)

  if (check) {
    const current = await readFile(outputPath, 'utf8').catch(() => '')
    if (current !== generated) {
      throw new Error('生成题库已过期，请执行 bun run content:generate')
    }
    console.log(`题库校验通过：${questions.length} 道题，未包含 answer 字段`)
    return
  }

  await writeFile(outputPath, generated)
  console.log(`已生成 ${questions.length} 道题：${outputPath}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void generateQuestionCatalog(process.argv.includes('--check')).catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
}
