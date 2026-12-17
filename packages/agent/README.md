# @vhhg/agent

纯会话是默认模式。可选能力包括用户记忆、附件、应用上下文、需确认的动作、服务端托管和多窗口。核心没有 Vue、React、数据库驱动或 CLI 依赖。

## 本地会话

以下代码在 Node.js 服务端使用 OpenAI 兼容的 Chat Completions 接口。模型密钥仅在运行环境中读取。不要把共享密钥写入浏览器构建产物。

```ts
import { createAgent, textOf } from '@vhhg/agent'

const agent = await createAgent({
  baseURL: process.env.MODEL_URL,
  apiKey: process.env.MODEL_KEY,
  model: process.env.MODEL_ID,
  scope: { userId: '42', projectId: 'player' },
  memory: { namespace: 'music', maxRecall: 5 },
  context: { maxTokens: 16000, reservedOutputTokens: 4000 },
})
const off = agent.on('delta', ({ event }) => {
  if (event.type === 'text') process.stdout.write(event.text)
})
const reply = await agent.send('推荐三种适合通勤的音乐风格')
off()
const finalText = textOf(reply)
```

- 提供模型服务的基地址或完整 chat/completions 地址。不填 model 时会请求 models。只有一个候选时自动选用，多个候选时调用 `await agent.models()`，然后用 `sessions.update(id,{model})` 指定。无法列举模型的服务需要直接指定 model。兼容非流式 JSON 响应，必要时设置 `streaming:false`。
- `await agent.sessions.create({title})` 创建并选择会话。也可在没有活动会话时直接 send。使用 `list(query)` 搜索，另有 get、select、messages、update、clear 和 remove。update 可以修改标题、草稿、归档和置顶等字段。历史保留文件引用。
- `agent.send({sessionId,text,files,signal})` 支持多会话并行，单个会话同一时刻仅运行一轮。`stop(sessionId)` 取消指定会话的当前轮次，原发送 Promise 会拒绝。调用 `retry(sessionId)` 重新发送最后一条用户消息。错误状态和用量可从 runs 读取。
- `subscribe` 订阅快照，`on('started'|'delta'|'finished'|'warning', callback)` 订阅事件。`useAgent(agent)` 从 `/vue` 或 `/react` 导入。通过 messages 的 parts 渲染文本、进度、附件、预览和执行结果。
- 浏览器默认按 scope 和记忆命名空间使用 IndexedDB，Node 默认使用内存。传入 `storage:false` 禁用持久化。多个独立账号必须由宿主分配隔离的 scope 及存储键。

## 记忆和上下文

```ts
const preference = await agent.memory.remember({ key: 'genre', content: '喜欢轻摇滚' })
const matches = agent.memory.search('摇滚')
const unregister = agent.context.register({
  name: 'player',
  resolve: () => ({ currentTrack: 'Demo' }),
})
await agent.send('根据我的喜好推荐风格')
unregister()
await agent.memory.forget(preference.id)
```

历史消息按上下文预算选取。默认允许对较早轮次做摘要，原始消息保留。`autoCompact:false` 禁用自动生成摘要。预算使用估算值，可以通过 countTokens 替换。运行记录的 contextUsage.omitted 表示因预算省略的条数。单轮输入本身过大时会拒绝，宿主可切分文件或提供摘要解析器。

`memory.autoExtract` 默认关闭。启用时只从用户文本提取候选记忆，会额外调用模型，可提供 extract 自定义实现。自动提取不会覆盖手动写入的同键记录。自动摘要也可能产生模型费用。存储、原文和召回的资料中可能存在隐私信息，应用负责保留期限、访问控制和告知用户。清空会话不会同时清空长期记忆，请单独调用 `memory.clear()`。

## 文件问答

```ts
const file = new File(['今天讨论了播放队列'], 'notes.txt')
await agent.send({ text: '总结附件', files: [file] })
await agent.send('提到了什么功能？')
```

默认读取文本、代码、Markdown、CSV、JSON 等。默认上限为每批 5 个文件、单文件 10 MiB、合计 20 MiB。可通过 attachments 选项修改。设置 `vision:true` 或 `pdf:true` 后发送内联图片或 PDF，需要模型和接口支持相应格式。上传成功不代表模型一定能读懂该格式。

- `attachments.registerParser({extensions,parse})` 接入 DOCX、XLSX、转写等宿主解析服务。parse 返回文本或其他 InputPart。
- 在支持文件 ID 的服务上，可以传入 `attachments:fileService({endpoint,apiKey,accept:['application/pdf']})`。通过 multipart 上传，再发送文件 ID。也可自行实现 upload、resolve、remove。非内联的文件数据由上传服务保存。
- `const ref = await agent.attachments.upload(file,signal,onProgress)` 后调用 `agent.send({text,attachments:[ref]})`。后续追问按预算重新解析最近一轮附件。大文件优先使用外部存储。需要清理远端文件时显式调用 `agent.attachments.remove(ref)`，先检查是否仍被会话引用。

## 应用动作

不注册动作时只发送聊天消息。模型支持原生函数调用时使用默认模式。只支持文本的服务可设置 `actionMode:'json'`。每轮接受一个动作，参数先按声明的对象结构校验。支持 object、array、string、boolean、integer、number 及类型中列出的约束。拒绝未声明的字段。

```ts
agent.actions.register({
  name: 'play_song',
  description: '根据用户的请求播放歌曲',
  schema: {
    type: 'object',
    properties: { title: { type: 'string', minLength: 1 } },
    required: ['title'],
  },
  preview: async ({ title }: { title: string }) => library.findAccessibleTrack(title),
  execute: async (_params, track, ctx) => player.play(track.id, ctx.idempotencyKey),
})
```

预览只执行查询。渲染 action-preview 部件时，用 actionId 和 version 对比当前 drafts。只有最新版本且状态为 draft 才显示确认按钮。用户点击后调用 `await agent.actions.confirm(id,version)`。取消用 cancel，调整条件用 revise 或继续对话。执行失败或中断后检查业务系统的结果，不自动重放副作用。只有允许自动执行的低风险操作才应显式选择 `confirmation:'none'`。宿主必须再次验证 ID、授权和幂等键。复杂操作请在事务内完成。

## 手机网页与服务端

服务端提供标准 Fetch 形式的 `Request => Promise<Response>` 处理器。以下示例使用 Node.js 的 DatabaseSync。宿主通过 authenticate 确认用户身份，使用自己的 Web 框架挂载 GET/POST，限制请求体大小。每个登录用户和作用域在单个服务进程中复用一个实例。

```ts
import { createAgent, scopeKey, type Agent, type AgentState } from '@vhhg/agent'
import { createAgentHandler, sqliteStorage } from '@vhhg/agent/server'
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('chat.db')
const sessions = new Map<string, Promise<Agent>>()
const handler = createAgentHandler({
  async resolve(request) {
    const userId = await authenticate(request)
    if (!userId) return null
    const scope = { userId }
    const key = scopeKey(scope)
    if (!sessions.has(key)) {
      const instance = createAgent({
        scope,
        baseURL: process.env.MODEL_URL,
        apiKey: process.env.MODEL_KEY,
        model: process.env.MODEL_ID,
        storage: sqliteStorage<AgentState>(db, key),
      })
      sessions.set(key, instance)
      instance.catch(() => sessions.delete(key))
    }
    return sessions.get(key)!
  },
})
```

客户端连接同源接口。以下代码中的 userId 来自当前登录用户。

```ts
import { createAgentClient } from '@vhhg/agent/client'
import { scopeKey, type AgentState } from '@vhhg/agent'
import { indexedDBStorage } from '@vhhg/agent/storage'

const scope = scopeKey({ userId })
const client = await createAgentClient({
  endpoint: '/api/agent',
  scope,
  cache: indexedDBStorage<AgentState>('cache:' + scope),
})
const disconnect = client.connect()
await client.send('你好')
// 页面卸载时停止接收事件
disconnect()
```

GET 返回当前快照，SSE 连接初始和已提交的变更推送快照，生成过程中只推送正在输出的消息。POST 在服务进程中执行命令。断开订阅不会停止这轮生成，重连后重新同步。缓存只对当前登录身份使用，注销时由宿主清理。部署在长驻进程，并关闭代理的 SSE 缓冲。服务进程重启会恢复持久化消息并标记中断任务，不能恢复已经终止的模型请求。SQLite 适配器保存每个作用域的 JSON 快照，多进程写入要另外协调。

## 外部运行时与窗口

- `/zephyr` 的 `createZephyrRuntime(api,options)` 适配 Zephyr 全局 requirement session API。通过 `createAgent({mode:'delegated',runtime})` 接入。由 Zephyr 服务运行 CLI、控制权限及续接会话。该适配器使用会话级事件，项目卡片执行流可使用自定义 provider。
- `/websocket` 的 `createWebSocketTransport` 允许自定义启动、解码、停止和断线续接。事件带 sessionId 和 runId。启用 resume 时由服务端提供事件序号及重放能力。
- `/windows` 的 `createWindowManager()` 管理窗口注册、焦点、调整大小、最小化、最大化和平铺。通过 `open({id,type:'agent',title,meta:{sessionId}})` 绑定会话，`getLayout({width,height})` 获取几何信息，`fit` 把溢出窗口收入最小化列表。关闭窗口与停止生成分别调用。

## 默认组件

AgentWindow 接受 agent 实例。mode 可设置 embedded、sidebar、floating 或 fullscreen。可分别导入 SessionSidebar、MessageList、Composer 和 MemoryPanel。 从 `@vhhg/agent/vue/components` 或 `@vhhg/agent/react/components` 引入 AgentWindow，同时加载下面的样式。只用无头逻辑时可省略组件和 CSS。

## 可选样式

在应用入口显式引入 `import '@vhhg/agent/style.css'`。以下 HTML 只展示类名和状态属性，数据和事件由应用绑定。React 使用 className。可在容器上设置 `--hk-accent`、`--hk-radius`、`--hk-surface` 等变量，或用普通 CSS 覆盖 `@layer headless-kit` 中的规则。

```html
<section class="hk-agent">
  <div class="hk-thread">
    <div class="hk-message" data-role="user">你好</div>
  </div>
  <form class="hk-composer">
    <textarea aria-label="消息"></textarea>
    <button class="hk-send">发送</button>
  </form>
</section>
```
