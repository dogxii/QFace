import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { type QuestionCategoryKey, questionCategories } from './question-content'
import {
  createManagedQuestion,
  listManagedQuestions,
  type ManagedQuestion,
  updateManagedQuestion,
} from './question-store'

const categoryEntries = Object.entries(questionCategories) as Array<[QuestionCategoryKey, string]>
const command = process.argv[2]
const lookupArgument = process.argv[3]
const prompt = createInterface({ input: stdin, output: stdout })

function usage() {
  console.log(`
用法：
  bun run content:question add
  bun run content:question edit <题号 | UUID>

编辑时直接回车会保留原值；来源或标签输入 - 可清空该字段。
`)
}

async function ask(label: string, defaultValue?: string) {
  const suffix = defaultValue ? ` [${defaultValue}]` : ''
  return (await prompt.question(`${label}${suffix}：`)).trim()
}

async function askRequired(label: string, defaultValue?: string) {
  const answer = await ask(label, defaultValue)
  const value = answer || defaultValue
  if (!value) throw new Error(`${label}不能为空`)
  return value
}

async function askCategory(defaultValue?: QuestionCategoryKey) {
  console.log(`岗位：${categoryEntries.map(([key, name]) => `${key}（${name}）`).join(' / ')}`)
  const value = await askRequired('岗位', defaultValue)
  const category = categoryEntries.find(([key, name]) => value === key || value === name)?.[0]
  if (!category) throw new Error(`未知岗位：${value}`)
  return category
}

async function askDifficulty(defaultValue?: number) {
  const value = await askRequired('难度（1 初级 / 2 中级 / 3 高级）', defaultValue?.toString())
  if (value !== '1' && value !== '2' && value !== '3') throw new Error('难度只能是 1、2 或 3')
  return Number(value) as 1 | 2 | 3
}

function parseTags(value: string) {
  return value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
}

async function askTags(defaultValue?: string[]) {
  const answer = await ask('标签（逗号分隔）', defaultValue?.join(', '))
  if (!answer) return defaultValue ?? []
  if (answer === '-') return []
  return parseTags(answer)
}

async function askOptional(label: string, defaultValue?: string) {
  const answer = await ask(label, defaultValue)
  if (!answer) return defaultValue
  return answer === '-' ? undefined : answer
}

async function addQuestion() {
  const category = await askCategory()
  const ref = await askRequired('题号 ref（如 js-001）')
  const question = await createManagedQuestion({
    category,
    ref,
    module: await askRequired('模块'),
    difficulty: await askDifficulty(),
    title: await askRequired('题目'),
    tags: await askTags(),
    source: await askOptional('来源（可选）'),
  })

  console.log(`已新增 ${question.ref}（${question.id}）`)
}

function findQuestion(questions: ManagedQuestion[], lookup: string) {
  return questions.find(
    (question) =>
      question.id === lookup || question.ref === lookup || question.aliases?.includes(lookup),
  )
}

async function editQuestion(lookup?: string) {
  const target = lookup ?? (await askRequired('要编辑的题号或 UUID'))
  const found = findQuestion(await listManagedQuestions(), target)
  if (!found) throw new Error(`未找到题目：${target}`)

  const category = await askCategory(found.category)
  const question = await updateManagedQuestion(found.id, {
    category,
    ref: await askRequired('题号 ref', found.ref),
    module: await askRequired('模块', found.module),
    difficulty: await askDifficulty(found.difficulty),
    title: await askRequired('题目', found.title),
    tags: await askTags(found.tags),
    source: await askOptional('来源（可选）', found.source),
  })

  console.log(`已更新 ${question.ref}（UUID 保持 ${question.id}）`)
}

try {
  if (command === 'help' || command === '--help' || command === '-h' || !command) {
    usage()
  } else if (command === 'add') {
    await addQuestion()
  } else if (command === 'edit') {
    await editQuestion(lookupArgument)
  } else {
    usage()
    process.exitCode = 1
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : '题库操作失败')
  process.exitCode = 1
} finally {
  prompt.close()
}
