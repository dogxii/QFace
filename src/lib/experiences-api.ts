import { apiGet, apiSend } from '@/lib/community-api'
import type { Experience, ExperienceInput, ExperienceSort } from '@/types/experience'

export interface ExperienceListOptions {
  query?: string
  mine?: boolean
  sort?: ExperienceSort
}

function isExperiencesPayload(payload: unknown): payload is { experiences: Experience[] } {
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      'experiences' in payload &&
      Array.isArray(payload.experiences),
  )
}

function isExperiencePayload(payload: unknown): payload is { experience: Experience | null } {
  return Boolean(payload && typeof payload === 'object' && 'experience' in payload)
}

export async function getExperiences(options: ExperienceListOptions = {}) {
  const params = new URLSearchParams()
  const query = options.query?.trim() ?? ''
  if (query.trim()) params.set('q', query.trim())
  if (options.mine) params.set('mine', '1')
  if (options.sort === 'hot') params.set('sort', 'hot')

  const payload = await apiGet<{ experiences: Experience[] }>(
    `/api/experiences${params.size ? `?${params.toString()}` : ''}`,
  )
  if (!isExperiencesPayload(payload)) throw new Error('面经列表格式错误')
  return payload
}

export async function getExperience(id: string) {
  const payload = await apiGet<{ experience: Experience | null }>(`/api/experiences/${id}`)
  if (!isExperiencePayload(payload)) throw new Error('面经数据格式错误')
  return payload
}

export function createExperience(input: ExperienceInput) {
  return apiSend<{ experience: Experience | null }>('/api/experiences', 'POST', input)
}

export function updateExperience(id: string, input: ExperienceInput) {
  return apiSend<{ experience: Experience | null }>(`/api/experiences/${id}`, 'PATCH', input)
}

export function deleteExperience(id: string) {
  return apiSend<{ ok: true }>(`/api/experiences/${id}`, 'DELETE')
}

export function voteExperience(id: string, value: -1 | 0 | 1) {
  return apiSend<{ experience: Experience | null }>(`/api/experiences/${id}/vote`, 'POST', {
    value,
  })
}
