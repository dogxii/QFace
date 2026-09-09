import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const categoryNames: Record<string, string> = {
  frontend: '前端',
  'ai-agent': 'AI Agent',
  golang: 'Golang',
  java: 'Java',
}

const sourceQuestionSchema = z.object({
  id: z.string().trim().min(1),
  module: z.string().trim().min(1),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  question: z.string().trim().min(1),
  answer: z.string().min(1),
  tags: z.array(z.string()),
  source: z.string().optional(),
})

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

interface SourceQuestion extends Omit<GeneratedQuestion, 'id' | 'ref' | 'slug' | 'contentHash'> {
  sourceKey: string
}

interface QuestionIdentity {
  id: string
  ref: string
  slug: string
  aliases?: string[]
}

interface QuestionIdentityFile {
  version: 1
  identities: Record<string, QuestionIdentity>
}

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = path.resolve(
  process.env.IFACE_QUESTIONS_DIR ?? path.join(workspaceRoot, '../iFace/public/questions'),
)
const outputPath = path.join(workspaceRoot, 'src/generated/questions.json')
const identitiesPath = path.join(workspaceRoot, 'content/question-identities.json')
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const publicSegmentPattern = /^[a-z0-9][a-z0-9-]{1,63}$/i

function hashQuestion(question: Omit<GeneratedQuestion, 'contentHash'>) {
  return createHash('sha256').update(JSON.stringify(question)).digest('hex')
}

function createUuidV7() {
  const bytes = randomBytes(16)
  let timestamp = BigInt(Date.now())

  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn)
    timestamp >>= 8n
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x70
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function assertIdentity(sourceKey: string, identity: QuestionIdentity) {
  if (!uuidV7Pattern.test(identity.id)) throw new Error(`题目 ${sourceKey} 的 UUIDv7 无效`)
  if (!publicSegmentPattern.test(identity.ref)) throw new Error(`题目 ${sourceKey} 的展示题号无效`)
  if (!publicSegmentPattern.test(identity.slug)) throw new Error(`题目 ${sourceKey} 的 slug 无效`)
  if (identity.aliases?.some((alias) => !publicSegmentPattern.test(alias))) {
    throw new Error(`题目 ${sourceKey} 的 slug 别名无效`)
  }
}

async function readIdentities(): Promise<QuestionIdentityFile> {
  const raw = await readFile(identitiesPath, 'utf8').catch(() => '')
  if (!raw) return { version: 1, identities: {} }

  const parsed = JSON.parse(raw) as Partial<QuestionIdentityFile>
  if (parsed.version !== 1 || !parsed.identities || typeof parsed.identities !== 'object') {
    throw new Error(`题目身份文件格式无效：${identitiesPath}`)
  }
  for (const [sourceKey, identity] of Object.entries(parsed.identities)) {
    assertIdentity(sourceKey, identity)
  }
  return { version: 1, identities: parsed.identities }
}

async function writeIdentities(file: QuestionIdentityFile) {
  await mkdir(path.dirname(identitiesPath), { recursive: true })
  await writeFile(identitiesPath, `${JSON.stringify(file, null, 2)}\n`)
}

async function loadSourceQuestions() {
  const directories = await readdir(sourceRoot, { withFileTypes: true })
  const questions: SourceQuestion[] = []
  const sourceKeys = new Set<string>()

  for (const directory of directories.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!directory.isDirectory()) continue

    const category = categoryNames[directory.name]
    if (!category) {
      throw new Error(`未识别的题目分类目录：${directory.name}`)
    }

    const categoryPath = path.join(sourceRoot, directory.name)
    const files = (await readdir(categoryPath)).filter((file) => file.endsWith('.json')).sort()

    for (const file of files) {
      const filePath = path.join(categoryPath, file)
      const raw = JSON.parse(await readFile(filePath, 'utf8')) as unknown
      const parsed = z.array(sourceQuestionSchema).safeParse(raw)

      if (!parsed.success) {
        throw new Error(`${filePath} 校验失败：${z.prettifyError(parsed.error)}`)
      }

      for (const item of parsed.data) {
        if (sourceKeys.has(item.id)) {
          throw new Error(`发现重复的题库源键：${item.id}`)
        }
        sourceKeys.add(item.id)

        // Deliberately construct a new object. The iFace `answer` field must never enter QFace.
        questions.push({
          sourceKey: item.id,
          category,
          module: item.module,
          difficulty: item.difficulty,
          title: item.question,
          tags: [...new Set(item.tags.map((tag) => tag.trim()).filter(Boolean))],
          ...(item.source?.trim() ? { source: item.source.trim() } : {}),
        })
      }
    }
  }

  return questions
}

async function loadQuestions() {
  const sourceQuestions = await loadSourceQuestions()
  const identities = await readIdentities()
  let identitiesChanged = false

  for (const question of sourceQuestions) {
    if (identities.identities[question.sourceKey]) continue
    if (process.argv.includes('--check')) {
      throw new Error(`题目 ${question.sourceKey} 缺少永久身份，请执行 bun run content:generate`)
    }

    identities.identities[question.sourceKey] = {
      id: createUuidV7(),
      ref: question.sourceKey,
      slug: question.sourceKey,
    }
    identitiesChanged = true
  }

  const ids = new Set<string>()
  const refs = new Set<string>()
  const slugs = new Set<string>()
  const questions = sourceQuestions.map(({ sourceKey, ...question }) => {
    const identity = identities.identities[sourceKey]
    if (!identity) throw new Error(`题目 ${sourceKey} 缺少永久身份`)
    assertIdentity(sourceKey, identity)

    if (ids.has(identity.id)) throw new Error(`发现重复题目 UUID：${identity.id}`)
    if (refs.has(identity.ref)) throw new Error(`发现重复展示题号：${identity.ref}`)
    const paths = [identity.slug, ...(identity.aliases ?? [])]
    for (const path of paths) {
      if (slugs.has(path)) throw new Error(`发现重复题目 slug：${path}`)
      slugs.add(path)
    }
    ids.add(identity.id)
    refs.add(identity.ref)

    const publicQuestion = {
      id: identity.id,
      ref: identity.ref,
      slug: identity.slug,
      ...(identity.aliases?.length ? { aliases: identity.aliases } : {}),
      ...question,
    }
    return { ...publicQuestion, contentHash: hashQuestion(publicQuestion) }
  })

  if (identitiesChanged) await writeIdentities(identities)
  return questions
}

function serialize(questions: GeneratedQuestion[]) {
  const categories = Object.values(categoryNames).map((name) => ({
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

const questions = await loadQuestions()
const generated = serialize(questions)

if (process.argv.includes('--check')) {
  const current = await readFile(outputPath, 'utf8').catch(() => '')
  if (current !== generated) {
    throw new Error('生成题库已过期，请执行 bun run content:generate')
  }
  console.log(`题库校验通过：${questions.length} 道题，未包含 answer 字段`)
} else {
  await writeFile(outputPath, generated)
  console.log(`已生成 ${questions.length} 道题：${outputPath}`)
}
