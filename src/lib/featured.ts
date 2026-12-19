import { getQuestionBySlug } from '@/lib/questions'

// Editorial practice prompts, separate from user-authored answers and replies.
const prompts = [
  ['js-002', '不用计数器举例，你会怎么讲？'],
  ['agent-001', '如果仅仅给聊天机器人接上一个工具，它就算 Agent 了吗？'],
  ['go-concurrency-001', '如果一个任务在等待网络，其他 goroutine 还能继续跑吗？'],
  ['react-002', '为什么切换聊天室时，在上一个房间订阅的消息还会收到？'],
  ['java-basics-002', '两个文本一样的字符串，为什么有时候用 == 比出来是 false？'],
  ['rag-001', '如果资料库里的文档刚更新，答案就一定会跟着变吗？'],
  ['js-006', '同步日志、Promise 回调和零延时定时器，谁会先打印？'],
  ['go-basics-010', '把读和写拆给不同的 goroutine，就能避免冲突吗？'],
  ['java-concurrency-001', '两个互不依赖的接口怎么同时请求，再合成一次结果？'],
  ['llm-002', '中文和英文的长度一样，为什么消耗的 token 数不一定相同？'],
  ['ts-002', '要给第三方模块补类型，和定义一个联合类型时，你的选择一样吗？'],
  ['go-basics-001', '为什么在内层作用域重新写一次 :=，外面的变量没有改变？'],
] as const

export const featured = prompts.flatMap(([slug, prompt], index) => {
  const question = getQuestionBySlug(slug)
  return question ? [{ question, prompt, index }] : []
})

export function featuredFor(topic?: string) {
  return featured.filter(({ question }, index) => !index || !topic || question.category === topic)
}
