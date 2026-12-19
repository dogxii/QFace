import { Link, useRouterState } from '@tanstack/react-router'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { artwork } from '@/components/avatar'
import { BookmarkButton } from '@/components/bookmark-button'
import { CommunityComments } from '@/components/community-comments'
import { MasteryStars } from '@/components/progress'
import { QuestionLabel, Reference } from '@/components/question-label'
import {
  QuestionModuleDrawer,
  QuestionStepNav,
  ReturnToList,
} from '@/components/question-module-navigator'
import { ShareButton } from '@/components/share-button'
import { featured, featuredFor } from '@/lib/featured'
import { useMastery } from '@/lib/mastery'
import { allQuestions, getQuestionBySlug, moduleLabel, questionText } from '@/lib/questions'
import { useSession } from '@/lib/session'
import { questionRoute } from '@/router'

export function QuestionPage() {
  const { slug } = questionRoute.useParams()
  const { user, loading } = useSession()
  const question = getQuestionBySlug(slug)
  const { masteryMap, setMastery } = useMastery()
  const location = useRouterState({ select: (state) => state.location })
  const origin = location.state.qfaceList

  useEffect(() => {
    document.title = question
      ? `${questionText(question.title).heading} · QFace`
      : '问题不存在 · QFace'
  }, [question])

  if (!question) {
    return (
      <main className="page-shell centered-page">
        <p className="error-code">404</p>
        <h1>问题不存在</h1>
        <Link className="text-link" to="/" search={{ view: 'bank' }}>
          返回题库
        </Link>
      </main>
    )
  }

  const prompt = featured.find((item) => item.question.id === question.id)
  const moduleQuestions = allQuestions.filter(
    (item) => item.category === question.category && item.module === question.module,
  )
  const path =
    origin?.to === '/' && origin.search.view !== 'bank'
      ? featuredFor(origin.search.topic).map((item) => item.question)
      : []
  const sequence = path.some((item) => item.id === question.id) ? path : moduleQuestions
  const current = sequence.findIndex((item) => item.id === question.id)
  const listSearch = { category: question.category, module: question.module }
  const { heading, code } = questionText(question.title)
  return (
    <main className="page-shell question-page">
      <nav className="question-breadcrumb" aria-label="当前位置">
        <ReturnToList listSearch={listSearch}>
          <ArrowLeft size={17} />
        </ReturnToList>
        <ChevronRight size={12} aria-hidden="true" />
        <Link to="/" search={{ view: 'bank', category: question.category }}>
          {question.category}
        </Link>
        <ChevronRight size={12} aria-hidden="true" />
        <QuestionModuleDrawer
          module={moduleLabel(question.module)}
          questions={moduleQuestions}
          currentQuestionId={question.id}
        />
        <span>· {['', '初级', '中级', '高级'][question.difficulty]}</span>
        <Reference question={question} />
      </nav>
      <div className="question-main">
        <article className="question-intro">
          <div className="question-title">
            <h1>
              <QuestionLabel title={heading} split={!!prompt} />
            </h1>
            <BookmarkButton sourceId={question.id} />
            <ShareButton title={heading} />
          </div>
          {code && (
            <pre className="question-code">
              <code>{code}</code>
            </pre>
          )}
          {prompt ? (
            <div className="practice-cue">
              <img className="portrait" src={artwork(prompt.index)} width={35} height={35} alt="" />
              <p className="practice-prompt">
                <strong>练习追问</strong>
                {prompt.prompt}
              </p>
            </div>
          ) : (
            <div className="question-topics">
              {question.tags.map((tag) => (
                <Link key={tag} to="/" search={{ view: 'bank', q: tag }}>
                  #{tag}
                </Link>
              ))}
            </div>
          )}
        </article>
        {loading ? (
          <div role="status">加载作答…</div>
        ) : (
          <CommunityComments
            key={`${question.id}:${user?.id ?? 'guest'}`}
            sourceId={question.id}
            openDiscussion={location.hash === 'discussion'}
            writing={location.state.qfaceWrite}
            rating={
              <MasteryStars
                sourceId={question.id}
                value={masteryMap[question.id] ?? 0}
                onChange={setMastery}
              />
            }
          />
        )}
        <QuestionStepNav
          previous={sequence[current - 1]}
          next={sequence[current + 1]}
          listSearch={listSearch}
        />
      </div>
    </main>
  )
}
