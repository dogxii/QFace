import { requireAuth } from '../../_lib/auth'
import { json, noStore } from '../../_lib/http'
import { isKnownQuestionId } from '../../_lib/questions'
import type { Env } from '../../_lib/types'

interface Reply {
  id: string
  sourceId: string
  content: string
  createdAt: string
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const { user } = await requireAuth(request, env)
  // Only show the viewer's own replies to still-visible question threads.
  const rows = await env.DB.prepare(
    `SELECT reply.id, reply.source_id AS sourceId,
            reply.content, reply.created_at AS createdAt
       FROM comments AS reply
       JOIN comments AS parent
         ON parent.id = reply.parent_id AND parent.source_id = reply.source_id
      WHERE reply.user_id = ? AND reply.status = 'visible' AND parent.status = 'visible'
        AND reply.source_id NOT LIKE 'exp-%'
      ORDER BY reply.created_at DESC`,
  )
    .bind(user.id)
    .all<Reply>()

  return noStore(
    json({ replies: rows.results.filter((reply) => isKnownQuestionId(reply.sourceId)) }),
  )
}
