import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, MessageCircle, PencilLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Avatar, artwork } from '@/components/avatar'
import { BookmarkButton } from '@/components/bookmark-button'
import { QuestionLabel, Reference } from '@/components/question-label'
import { getComments, type QuestionStatsMap } from '@/lib/community-api'
import { featuredFor } from '@/lib/featured'
import type { LocalNote } from '@/lib/local-notes'
import { moduleLabel, questionCatalog } from '@/lib/questions'
import type { CommunityComment } from '@/types/community'
import { categories, type QuestionCategory } from '@/types/question'

export function AuthorStack({ comments }: { comments: CommunityComment[] }) {
  const authors = [...new Map(comments.map(({ user }) => [user.id, user])).values()].slice(0, 3)
  return authors.length ? (
    <span className="author-stack" aria-hidden="true">
      {authors.map((user) => (
        <Avatar key={user.id} user={user} />
      ))}
    </span>
  ) : null
}

export function FeaturedQuestions({
  topic,
  stats,
  localNotes,
}: {
  topic?: QuestionCategory
  stats: QuestionStatsMap | null
  localNotes: Record<string, LocalNote>
}) {
  const [lead, ...feed] = featuredFor(topic)
  const [answers, setAnswers] = useState<CommunityComment[]>([])
  const q = lead.question
  const note = localNotes[q.id]
  const reviewed = note?.answerReviewed || note?.explainReviewed
  const state = { qfaceList: { to: '/' as const, search: topic ? { topic } : {} } }
  const count = questionCatalog.count.toLocaleString('en-US')
  const answerCount = (stats?.[q.id]?.answerCount ?? 0) + (stats?.[q.id]?.explainCount ?? 0)

  useEffect(() => {
    if (!answerCount) return
    let active = true
    getComments(q.id)
      .then(({ comments }) => {
        if (active)
          setAnswers(
            comments.filter((c) => !c.parentId && (c.kind === 'answer' || c.kind === 'explain')),
          )
      })
      .catch(() => {
        if (active) setAnswers([])
      })
    return () => {
      active = false
    }
  }, [q.id, answerCount])

  return (
    <main className="featured">
      <section className="practice-hero">
        <img width={558} src="/conversation.svg" alt="" />
        <div className="hero-meta">
          <Link to="/" search={{ view: 'bank' }}>
            内置题库 · {count} 题
          </Link>
          <ChevronRight size={15} />
          <span className="hero-category">
            {q.category}
            <ChevronRight size={15} />
          </span>
          <span>{moduleLabel(q.module)}</span>
          <Reference question={q} />
        </div>
        <h1>
          <Link to="/q/$slug" params={{ slug: q.slug }} state={state}>
            <QuestionLabel title={q.title} split />
          </Link>
        </h1>
        <div className="hero-actions">
          <Link
            className="practice-button"
            to="/q/$slug"
            params={{ slug: q.slug }}
            state={{ ...state, qfaceWrite: true }}
          >
            <PencilLine size={17} />
            {reviewed ? '我的作答' : note ? '继续作答' : '写回答'}
          </Link>
          <Link
            className="read-answers"
            to="/q/$slug"
            params={{ slug: q.slug }}
            state={state}
            hash="discussion"
          >
            {answerCount > 0 && <AuthorStack comments={answers} />}
            {answerCount ? `看 ${answerCount} 条回答` : '查看讨论'}
            <ArrowRight size={17} />
          </Link>
          <BookmarkButton sourceId={q.id} />
        </div>
      </section>
      <section className="practice-feed" aria-label="精选问题">
        <div className="practice-bar">
          <nav className="practice-tabs" aria-label="精选方向">
            <Link to="/" search={{}} data-active={!topic} resetScroll={false}>
              全部精选
            </Link>
            {categories.map((category) => (
              <Link
                to="/"
                key={category}
                search={{ topic: category }}
                data-active={category === topic}
                resetScroll={false}
              >
                {category}
              </Link>
            ))}
          </nav>
          <Link className="browse-all" to="/" search={{ view: 'bank' }} aria-label="浏览全部题库">
            全部题库
            <ArrowRight size={16} />
          </Link>
        </div>
        {feed.map(({ question, prompt, index }) => {
          const count = stats?.[question.id]?.commentCount
          return (
            <article className="feed-entry" key={question.id} id={question.slug}>
              <img className="portrait" src={artwork(index)} alt="" width={47} height={47} />
              <div className="entry-text">
                <h2>
                  <Link to="/q/$slug" params={{ slug: question.slug }} state={state}>
                    <QuestionLabel title={question.title} />
                  </Link>
                </h2>
                <p className="practice-prompt">
                  <strong>练习追问</strong>
                  {prompt}
                </p>
              </div>
              <div className="entry-actions">
                <Reference question={question} />
                <Link
                  to="/q/$slug"
                  params={{ slug: question.slug }}
                  state={state}
                  hash="discussion"
                  aria-label={`查看讨论 · ${question.ref}`}
                >
                  <MessageCircle size={18} />
                  {count ? `${count} 条讨论` : '查看讨论'}
                </Link>
                <BookmarkButton sourceId={question.id} />
              </div>
            </article>
          )
        })}
        <div className="feed-end">
          <Link className="practice-button secondary" to="/" search={{ view: 'bank' }}>
            浏览 {count} 道题
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>
    </main>
  )
}
