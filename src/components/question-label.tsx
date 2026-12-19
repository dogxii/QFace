import { Fragment } from 'react'
import { questionText } from '@/lib/questions'
import type { Question } from '@/types/question'

export function Reference({ question }: { question: Question }) {
  return (
    <code className="question-ref" title={`题号 ${question.ref}`}>
      {question.ref}
    </code>
  )
}

// Render catalog text as text. Code snippets stay intact in the detail view.
export function QuestionLabel({ title, split }: { title: string; split?: boolean }) {
  const { heading } = questionText(title)
  const lines = split ? heading.replace('？', '？\n').trimEnd().split('\n') : [heading]
  return lines.map((line, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: positions in an immutable label can repeat
    <Fragment key={index}>
      {index > 0 && <br />}
      {line.split(/(`[^`]+`)/).map((text, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: the same code may occur more than once
        i % 2 === 1 ? <code key={i}>{text.slice(1, -1)}</code> : text,
      )}
    </Fragment>
  ))
}
