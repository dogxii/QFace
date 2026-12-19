import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { PencilLine, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BookmarkButton } from '@/components/bookmark-button'
import { FeaturedQuestions } from '@/components/featured-questions'
import { Pagination } from '@/components/pagination'
import { MasteryStars } from '@/components/progress'
import { QuestionLabel, Reference } from '@/components/question-label'
import { getQuestionStats, type QuestionStatsMap } from '@/lib/community-api'
import { featured } from '@/lib/featured'
import { notesChangedEvent, visibleNotes } from '@/lib/local-notes'
import { type MasteryMap, useMastery } from '@/lib/mastery'
import { filterQuestions, getModules, moduleLabel, questionCatalog } from '@/lib/questions'
import { useSession } from '@/lib/session'
import { homeRoute } from '@/router'
import type { Question } from '@/types/question'
import { categories, type QuestionCategory, type QuestionDifficulty } from '@/types/question'

type SortField = 'difficulty' | 'discussion' | 'mastery' | 'answered'
type QuestionSort =
  | 'default'
  | 'difficulty'
  | '-difficulty'
  | 'discussion'
  | '-discussion'
  | 'mastery'
  | '-mastery'
  | 'answered'
  | '-answered'

export interface HomeSearch {
  view?: 'bank'
  topic?: QuestionCategory
  q?: string
  category?: string
  module?: string
  difficulty?: QuestionDifficulty
  sort?: string
  page?: number
  resetFilters?: boolean
  remember?: boolean
}

const pageSize = 16
const memoryKey = 'qface:home-filter:v3'

const difficultyLabels: Record<QuestionDifficulty, string> = {
  1: '初级',
  2: '中级',
  3: '高级',
}

const sortLabels: Record<SortField, string> = {
  difficulty: '难度',
  discussion: '讨论',
  mastery: '掌握',
  answered: '作答',
}

function normalizedSort(sort: string): QuestionSort {
  if (
    [
      'difficulty',
      '-difficulty',
      'discussion',
      '-discussion',
      'mastery',
      '-mastery',
      'answered',
      '-answered',
    ].includes(sort)
  ) {
    return sort as QuestionSort
  }
  return 'default'
}

function getSortField(sort: QuestionSort) {
  if (sort === 'default') return undefined
  return sort.replace('-', '') as SortField
}

function sortLabel(sort: QuestionSort) {
  const field = getSortField(sort)
  if (!field) return ''
  return `${sortLabels[field]} ${sort.startsWith('-') ? '↓' : '↑'}`
}

function sortQuestions(
  questions: Question[],
  sort: QuestionSort,
  masteryMap: MasteryMap,
  questionStats: QuestionStatsMap,
  answeredSourceIds: Set<string>,
) {
  if (sort === 'default') return questions

  const order = new Map(questions.map((question, index) => [question.id, index]))
  const descending = sort.startsWith('-')
  const field = getSortField(sort)

  return [...questions].sort((left, right) => {
    let value = 0
    if (field === 'difficulty') value = left.difficulty - right.difficulty
    if (field === 'discussion')
      value =
        (questionStats[left.id]?.commentCount ?? 0) - (questionStats[right.id]?.commentCount ?? 0)
    if (field === 'mastery') value = (masteryMap[left.id] ?? 0) - (masteryMap[right.id] ?? 0)
    if (field === 'answered')
      value = Number(answeredSourceIds.has(left.id)) - Number(answeredSourceIds.has(right.id))
    if (value !== 0) return descending ? -value : value
    return (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0)
  })
}

function cleanSearch(search: Partial<HomeSearch>) {
  const category = categories.includes(search.category as (typeof categories)[number])
    ? search.category
    : undefined
  const modules = getModules(category)
  const module = search.module && modules.includes(search.module) ? search.module : undefined
  const sort = normalizedSort(search.sort ?? 'default')

  return {
    q: search.q?.trim() ?? '',
    category,
    module,
    difficulty: search.difficulty,
    sort,
    page: search.page && search.page > 0 ? search.page : 1,
  }
}

function hasUsefulCleanSearch(search: ReturnType<typeof cleanSearch>) {
  return Boolean(
    search.q ||
      search.category ||
      search.module ||
      search.difficulty ||
      search.sort !== 'default' ||
      search.page > 1,
  )
}

function toCache(search: ReturnType<typeof cleanSearch>) {
  const params = new URLSearchParams()
  if (search.q) params.set('q', search.q)
  if (search.category) params.set('category', search.category)
  if (search.module) params.set('module', search.module)
  if (search.difficulty) params.set('difficulty', String(search.difficulty))
  if (search.sort !== 'default') params.set('sort', search.sort)
  if (search.page > 1) params.set('page', String(search.page))
  return params.toString()
}

function toRouterSearch(search: ReturnType<typeof cleanSearch>): HomeSearch {
  return {
    view: 'bank',
    ...(search.q ? { q: search.q } : {}),
    ...(search.category ? { category: search.category } : {}),
    ...(search.module ? { module: search.module } : {}),
    ...(search.difficulty ? { difficulty: search.difficulty } : {}),
    ...(search.sort !== 'default' ? { sort: search.sort } : {}),
    ...(search.page > 1 ? { page: search.page } : {}),
  }
}

function parseCache(value: string) {
  const params = new URLSearchParams(value)
  return cleanSearch({
    q: params.get('q') ?? '',
    category: params.get('category') ?? undefined,
    module: params.get('module') ?? undefined,
    difficulty: Number(params.get('difficulty')) as QuestionDifficulty,
    sort: params.get('sort') ?? 'default',
    page: Number(params.get('page') ?? 1),
  })
}

export function HomePage() {
  const search = homeRoute.useSearch()
  const { user } = useSession()
  const navigate = useNavigate({ from: '/' })
  const { masteryMap, setMastery } = useMastery()
  const [questionStats, setQuestionStats] = useState<QuestionStatsMap | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)

  const [query, setQuery] = useState(search.q ?? '')
  const hash = useRouterState({ select: (state) => state.location.hash })
  const [localNotes, setLocalNotes] = useState(() => visibleNotes(user?.id))
  const clean = useMemo(() => cleanSearch(search), [search])
  const modules = getModules(clean.category)

  useEffect(() => {
    document.title = search.view === 'bank' ? '内置题库 · QFace' : '精选 · QFace'
  }, [search.view])

  useEffect(() => {
    if (hash === 'catalog-search' && search.view === 'bank') {
      const field = document.getElementById('catalog-search') as HTMLInputElement | null
      field?.focus({ preventScroll: true })
      field?.select()
    }
  }, [hash, search.view])
  useEffect(() => {
    setQuery(clean.q)
  }, [clean.q])

  useEffect(() => {
    const updateLocalNotes = () => setLocalNotes(visibleNotes(user?.id))

    updateLocalNotes()
    window.addEventListener(notesChangedEvent, updateLocalNotes)
    window.addEventListener('storage', updateLocalNotes)

    return () => {
      window.removeEventListener(notesChangedEvent, updateLocalNotes)
      window.removeEventListener('storage', updateLocalNotes)
    }
  }, [user?.id])

  useEffect(() => {
    if (search.view !== 'bank') return
    try {
      if (search.remember) {
        const cached = localStorage.getItem(memoryKey)
        void navigate({
          search: cached ? toRouterSearch(parseCache(cached)) : { view: 'bank' },
          replace: true,
        })
        return
      }
      if (search.resetFilters || !hasUsefulCleanSearch(clean)) localStorage.removeItem(memoryKey)
      else localStorage.setItem(memoryKey, toCache(clean))
    } catch {
      // URL navigation also works with browser storage disabled.
    }
    if (search.resetFilters || search.remember)
      void navigate({ search: { view: 'bank' }, replace: true })
  }, [clean, navigate, search.remember, search.resetFilters, search.view])

  const filtered = useMemo(
    () =>
      filterQuestions({
        query: clean.q,
        category: clean.category,
        module: clean.module,
        difficulty: clean.difficulty,
      }),
    [clean.category, clean.difficulty, clean.module, clean.q],
  )
  const answeredSourceIds = useMemo(
    () =>
      new Set(
        Object.entries(localNotes)
          .filter(([, note]) => note.answerContent.trim() || note.explainContent.trim())
          .map(([sourceId]) => sourceId),
      ),
    [localNotes],
  )
  const sortedQuestions = useMemo(
    () => sortQuestions(filtered, clean.sort, masteryMap, questionStats ?? {}, answeredSourceIds),
    [answeredSourceIds, clean.sort, filtered, masteryMap, questionStats],
  )
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(clean.page, pageCount)
  const pageQuestions = useMemo(
    () => sortedQuestions.slice((page - 1) * pageSize, page * pageSize),
    [page, sortedQuestions],
  )

  useEffect(() => {
    let cancelled = false

    if (statsFailed) return
    getQuestionStats()
      .then((payload) => {
        if (!cancelled) setQuestionStats(payload.stats)
      })
      .catch(() => {
        if (!cancelled) setStatsFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [statsFailed])

  const updateSearch = (changes: Partial<HomeSearch>, typing = false) => {
    const nextClean = cleanSearch({
      ...clean,
      ...changes,
      page: changes.page ?? 1,
    })

    void navigate({ search: toRouterSearch(nextClean), replace: typing, resetScroll: !typing })
  }

  const notice = statsFailed && (
    <div className="stats-notice" role="status">
      讨论统计暂不可用
      <button type="button" onClick={() => setStatsFailed(false)}>
        重试
      </button>
    </div>
  )

  if (search.view !== 'bank' && featured.length) {
    return (
      <>
        {notice}
        <FeaturedQuestions topic={search.topic} stats={questionStats} localNotes={localNotes} />
      </>
    )
  }

  const origin = { qfaceList: { to: '/' as const, search: toRouterSearch(clean) } }
  const reset = () => {
    setQuery('')
    void navigate({ search: { view: 'bank' } })
  }
  const sorts: QuestionSort[] = [
    'difficulty',
    '-difficulty',
    '-discussion',
    'discussion',
    '-mastery',
    'mastery',
    '-answered',
    'answered',
  ]
  return (
    <main className="page-shell directory">
      <div className="directory-title">
        <h1>
          内置题库 <small>{questionCatalog.count.toLocaleString('en-US')} 道题</small>
        </h1>
        <select
          className="catalog-sort"
          value={clean.sort}
          onChange={(event) => updateSearch({ sort: event.currentTarget.value })}
          aria-label="题目排序"
        >
          <option value="default">默认排序</option>
          {sorts.map((sort) => (
            <option key={sort} value={sort}>
              {sortLabel(sort)}
            </option>
          ))}
        </select>
      </div>

      <div className="catalog-options">
        <label>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            id="catalog-search"
            aria-label="搜索问题"
            placeholder="搜题号、题目、模块或标签"
            value={query}
            onChange={(event) => {
              const value = event.currentTarget.value
              setQuery(value)
              updateSearch({ q: value }, true)
            }}
          />
        </label>
        <select
          value={clean.category ?? ''}
          aria-label="方向"
          onChange={(event) =>
            updateSearch({
              category: event.currentTarget.value || undefined,
              module: undefined,
            })
          }
        >
          <option value="">全部方向</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
        <select
          aria-label="模块"
          value={clean.module ?? ''}
          onChange={(event) => updateSearch({ module: event.currentTarget.value || undefined })}
        >
          <option value="">全部模块</option>
          {modules.map((module) => (
            <option key={module} value={module}>
              {moduleLabel(module)}
            </option>
          ))}
        </select>
        <select
          aria-label="难度"
          value={clean.difficulty ?? ''}
          onChange={(event) =>
            updateSearch({
              difficulty: (Number(event.currentTarget.value) as QuestionDifficulty) || undefined,
            })
          }
        >
          <option value="">全部难度</option>
          {Object.entries(difficultyLabels).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {notice}
      {hasUsefulCleanSearch({ ...clean, page: 1 }) && (
        <div className="catalog-result">
          <span role="status">{filtered.length.toLocaleString('en-US')} 道匹配</span>
          <button className="practice-link" type="button" onClick={reset}>
            重置
          </button>
        </div>
      )}
      {pageQuestions.length ? (
        pageQuestions.map((question) => {
          const count = questionStats?.[question.id]?.commentCount
          const answered = answeredSourceIds.has(question.id)
          return (
            <article className="directory-entry" id={question.slug} key={question.id}>
              <div className="entry-text">
                <h2>
                  <Link to="/q/$slug" params={{ slug: question.slug }} state={origin}>
                    <QuestionLabel title={question.title} />
                  </Link>
                </h2>
                <div className="entry-meta">
                  <Reference question={question} />
                  <span>
                    {question.category} · {moduleLabel(question.module)} ·{' '}
                    {difficultyLabels[question.difficulty]}
                  </span>
                  {count ? (
                    <Link
                      to="/q/$slug"
                      params={{ slug: question.slug }}
                      state={origin}
                      hash="discussion"
                    >
                      {count} 条讨论
                    </Link>
                  ) : null}
                  {answered && <span>有作答</span>}
                </div>
              </div>
              <MasteryStars
                sourceId={question.id}
                value={masteryMap[question.id] ?? 0}
                onChange={setMastery}
              />
              <Link
                className="write-link"
                to="/q/$slug"
                params={{ slug: question.slug }}
                state={{ ...origin, qfaceWrite: true }}
              >
                <PencilLine size={16} />
                {answered ? '继续作答' : '写回答'}
              </Link>
              <BookmarkButton sourceId={question.id} />
            </article>
          )
        })
      ) : (
        <div className="empty-list">
          <strong>没有匹配的问题</strong>
          <button className="practice-button secondary" type="button" onClick={reset}>
            显示全部题目
          </button>
        </div>
      )}
      <Pagination
        page={page}
        pageCount={pageCount}
        onPageChange={(page) => updateSearch({ page })}
      />
    </main>
  )
}
