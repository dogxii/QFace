import { Link } from '@tanstack/react-router'
import { ArrowLeft, Plus, Save, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  type ContentAdminCategory,
  type ContentAdminQuestion,
  type ContentAdminQuestionInput,
  createContentAdminQuestion,
  getContentAdminQuestions,
  updateContentAdminQuestion,
} from '@/lib/content-admin-api'

const categoryLabels: Record<ContentAdminCategory, string> = {
  frontend: '前端',
  'ai-agent': 'AI Agent',
  golang: 'Golang',
  java: 'Java',
}

const categoryOptions = Object.entries(categoryLabels) as Array<[ContentAdminCategory, string]>
const filterStorageKey = 'qface:content-admin:filters:v1'

function readStoredFilters() {
  if (typeof window === 'undefined') return { category: 'all' as const, module: 'all' }

  try {
    const value = JSON.parse(window.localStorage.getItem(filterStorageKey) ?? '{}') as {
      category?: string
      module?: string
    }
    const category = categoryOptions.some(([key]) => key === value.category)
      ? value.category
      : 'all'
    return { category: category as ContentAdminCategory | 'all', module: value.module || 'all' }
  } catch {
    return { category: 'all' as const, module: 'all' }
  }
}

function emptyDraft(): ContentAdminQuestionInput {
  return {
    ref: '',
    category: 'frontend',
    module: '',
    difficulty: 1,
    title: '',
    tags: [],
  }
}

function toDraft(question: ContentAdminQuestion): ContentAdminQuestionInput {
  const { id: _id, ...draft } = question
  return draft
}

function tagsToText(tags: string[]) {
  return tags.join(', ')
}

function textToTags(value: string) {
  return value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
}

export function ContentAdminPage() {
  const [questions, setQuestions] = useState<ContentAdminQuestion[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ContentAdminQuestionInput>(emptyDraft)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ContentAdminCategory | 'all'>(
    () => readStoredFilters().category,
  )
  const [module, setModule] = useState(() => readStoredFilters().module)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const modules = useMemo(
    () =>
      [
        ...new Set(
          questions
            .filter((item) => category === 'all' || item.category === category)
            .map((item) => item.module),
        ),
      ].sort((left, right) => left.localeCompare(right, 'zh-CN')),
    [category, questions],
  )

  const filteredQuestions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN')
    return questions.filter((item) => {
      if (category !== 'all' && item.category !== category) return false
      if (module !== 'all' && item.module !== module) return false
      if (!normalizedQuery) return true
      return [item.ref, ...(item.aliases ?? []), item.module, item.title, ...item.tags]
        .join('\n')
        .toLocaleLowerCase('zh-CN')
        .includes(normalizedQuery)
    })
  }, [category, module, query, questions])

  const selectedQuestion = questions.find((item) => item.id === selectedId) ?? null
  const refConflict = useMemo(() => {
    const ref = draft.ref.trim().toLowerCase()
    if (!ref) return null

    return (
      questions.find(
        (item) =>
          item.id !== selectedId &&
          [item.ref, ...(item.aliases ?? [])].some((path) => path.toLowerCase() === ref),
      ) ?? null
    )
  }, [draft.ref, questions, selectedId])

  useEffect(() => {
    try {
      window.localStorage.setItem(filterStorageKey, JSON.stringify({ category, module }))
    } catch {
      // Local filtering should still work when browser storage is unavailable.
    }
  }, [category, module])

  useEffect(() => {
    if (!loading && module !== 'all' && !modules.includes(module)) setModule('all')
  }, [loading, module, modules])

  useEffect(() => {
    document.title = '题库管理 · QFace'
    if (!import.meta.env.DEV) return

    getContentAdminQuestions()
      .then(({ questions: loadedQuestions }) => {
        setQuestions(loadedQuestions)
        setSelectedId(loadedQuestions[0]?.id ?? null)
        if (loadedQuestions[0]) setDraft(toDraft(loadedQuestions[0]))
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : '题库加载失败'),
      )
      .finally(() => setLoading(false))
  }, [])

  function selectQuestion(question: ContentAdminQuestion) {
    setSelectedId(question.id)
    setDraft(toDraft(question))
    setError('')
  }

  function startNewQuestion() {
    setSelectedId(null)
    setDraft(emptyDraft())
    setError('')
  }

  function updateDraft<Key extends keyof ContentAdminQuestionInput>(
    key: Key,
    value: ContentAdminQuestionInput[Key],
  ) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  async function saveQuestion() {
    setSaving(true)
    setError('')
    try {
      if (refConflict) throw new Error(`题号已被「${refConflict.title}」占用`)
      const payload = {
        ...draft,
        source: draft.source?.trim() || undefined,
        tags: textToTags(tagsToText(draft.tags)),
      }
      const saved = selectedQuestion
        ? await updateContentAdminQuestion(selectedQuestion.id, payload)
        : await createContentAdminQuestion(payload)

      setQuestions((current) => {
        const existingIndex = current.findIndex((item) => item.id === saved.question.id)
        if (existingIndex === -1) return [...current, saved.question]
        return current.map((item) => (item.id === saved.question.id ? saved.question : item))
      })
      setSelectedId(saved.question.id)
      setDraft(toDraft(saved.question))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  if (!import.meta.env.DEV) {
    return (
      <main className="content-admin content-admin--unavailable">
        <p>题库管理仅在本地开发环境开放。</p>
      </main>
    )
  }

  return (
    <main className="content-admin">
      <header className="content-admin__header">
        <div>
          <Link className="content-admin__back" to="/">
            <ArrowLeft aria-hidden="true" size={14} />
            题库
          </Link>
          <h1>题库管理</h1>
        </div>
        <span>{questions.length} 题</span>
      </header>

      <div className="content-admin__toolbar">
        <label className="content-admin__search">
          <Search aria-hidden="true" size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索题目、题号或标签"
          />
        </label>
        <select
          aria-label="岗位"
          value={category}
          onChange={(event) => {
            const nextCategory = event.target.value as ContentAdminCategory | 'all'
            setCategory(nextCategory)
            setModule('all')
          }}
        >
          <option value="all">全部岗位</option>
          {categoryOptions.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="模块"
          value={module}
          onChange={(event) => setModule(event.target.value)}
        >
          <option value="all">全部模块</option>
          {modules.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <button className="content-admin__new" type="button" onClick={startNewQuestion}>
          <Plus aria-hidden="true" size={16} />
          新题
        </button>
      </div>

      <div className="content-admin__layout">
        <section className="content-admin__list" aria-label="题目列表">
          <div className="content-admin__list-heading">{filteredQuestions.length} 题</div>
          {loading ? (
            <p className="content-admin__empty">加载中</p>
          ) : filteredQuestions.length ? (
            filteredQuestions.map((question) => (
              <button
                className={`content-admin__row${question.id === selectedId ? ' is-active' : ''}`}
                key={question.id}
                type="button"
                onClick={() => selectQuestion(question)}
              >
                <span>{question.title}</span>
                <small>
                  {categoryLabels[question.category]} · {question.module} · {question.ref}
                </small>
              </button>
            ))
          ) : (
            <p className="content-admin__empty">没有匹配题目</p>
          )}
        </section>

        <section className="content-admin__editor" aria-label="题目编辑器">
          <div className="content-admin__editor-heading">
            <span>{selectedQuestion ? selectedQuestion.id : '保存时生成 UUIDv7'}</span>
            {selectedQuestion?.aliases?.length ? (
              <small>旧链接 {selectedQuestion.aliases.join(' · ')}</small>
            ) : null}
          </div>
          <div className="content-admin__fields">
            <label>
              <span>题目</span>
              <textarea
                rows={3}
                value={draft.title}
                onChange={(event) => updateDraft('title', event.target.value)}
                placeholder="题目内容"
              />
            </label>
            <div className="content-admin__field-grid">
              <label>
                <span>岗位</span>
                <select
                  value={draft.category}
                  onChange={(event) =>
                    updateDraft('category', event.target.value as ContentAdminCategory)
                  }
                >
                  {categoryOptions.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>模块</span>
                <input
                  list="content-admin-modules"
                  value={draft.module}
                  onChange={(event) => updateDraft('module', event.target.value)}
                  placeholder="如 JS基础"
                />
              </label>
              <label>
                <span>难度</span>
                <select
                  value={draft.difficulty}
                  onChange={(event) =>
                    updateDraft('difficulty', Number(event.target.value) as 1 | 2 | 3)
                  }
                >
                  <option value={1}>初级</option>
                  <option value={2}>中级</option>
                  <option value={3}>高级</option>
                </select>
              </label>
            </div>
            <label>
              <span>题号</span>
              <input
                value={draft.ref}
                onChange={(event) => updateDraft('ref', event.target.value.toLowerCase())}
                placeholder="js-001"
                aria-invalid={Boolean(refConflict)}
              />
              {refConflict ? (
                <small className="content-admin__field-error" role="status">
                  已被「{refConflict.title}」占用
                </small>
              ) : null}
            </label>
            <label>
              <span>标签</span>
              <input
                value={tagsToText(draft.tags)}
                onChange={(event) => updateDraft('tags', textToTags(event.target.value))}
                placeholder="逗号分隔"
              />
            </label>
            <label>
              <span>来源</span>
              <input
                value={draft.source ?? ''}
                onChange={(event) => updateDraft('source', event.target.value || undefined)}
                placeholder="可选"
              />
            </label>
          </div>
          {error ? <p className="content-admin__error">{error}</p> : null}
          <div className="content-admin__actions">
            <button type="button" onClick={saveQuestion} disabled={saving}>
              <Save aria-hidden="true" size={16} />
              {saving ? '保存中' : '保存'}
            </button>
          </div>
          <datalist id="content-admin-modules">
            {modules.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </section>
      </div>
    </main>
  )
}
