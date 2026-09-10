import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  createManagedQuestion,
  listManagedQuestions,
  updateManagedQuestion,
} from './question-store'

type Next = (error?: unknown) => void

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(body))
}

async function readJson(request: IncomingMessage) {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > 1_000_000) throw new Error('请求内容过大')
  }
  if (!body) throw new Error('请求内容为空')
  return JSON.parse(body) as unknown
}

function isLoopbackRequest(request: IncomingMessage) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')
}

export async function questionAdminMiddleware(
  request: IncomingMessage,
  response: ServerResponse,
  next: Next,
) {
  const url = new URL(request.url ?? '/', 'http://localhost')
  if (!url.pathname.startsWith('/__content-admin/')) return next()
  if (!isLoopbackRequest(request)) return sendJson(response, 403, { error: '仅允许本机访问' })

  try {
    if (request.method === 'GET' && url.pathname === '/__content-admin/questions') {
      return sendJson(response, 200, { questions: await listManagedQuestions() })
    }

    if (request.method === 'POST' && url.pathname === '/__content-admin/questions') {
      return sendJson(response, 201, {
        question: await createManagedQuestion(await readJson(request)),
      })
    }

    const match = url.pathname.match(/^\/__content-admin\/questions\/([^/]+)$/)
    if (request.method === 'PUT' && match) {
      return sendJson(response, 200, {
        question: await updateManagedQuestion(
          decodeURIComponent(match[1]),
          await readJson(request),
        ),
      })
    }

    return sendJson(response, 404, { error: '接口不存在' })
  } catch (error) {
    return sendJson(response, 400, {
      error: error instanceof Error ? error.message : '题库操作失败',
    })
  }
}
