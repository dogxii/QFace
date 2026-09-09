import { json } from '../../_lib/http'
import { getQuestionStatsRows, toQuestionStats } from '../../_lib/question-stats'
import { isKnownQuestionId } from '../../_lib/questions'
import type { Env } from '../../_lib/types'

// Stats are inexpensive to read but must not keep a pre-migration catalog mapping alive for an hour.
const cacheControl = 'public, max-age=60, s-maxage=60, stale-while-revalidate=60'

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const rows = (await getQuestionStatsRows(env)).filter((row) => isKnownQuestionId(row.source_id))

  return json(
    {
      stats: Object.fromEntries(rows.map((row) => [row.source_id, toQuestionStats(row)])),
    },
    {
      headers: {
        'cache-control': cacheControl,
      },
    },
  )
}
