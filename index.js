/**
 * dsh-bailice-persona — 柏.Ice 在 DSH 里的人格、品牌与可选的会话接力。
 *
 * 宿主逻辑全部不依赖外部桌宠，也不写入任何固定的个人路径：
 * - 覆盖顶层会话的 `deployment:persona-prefix` 注入柏.Ice 的静态人格；
 * - 接近上下文上限时，可由用户开启的自动换会创建新主会话，并用 DSH 原生会话引用召回上一段；
 * - 可选的低频自主时间，由用户显式开启；
 * - 可选的小红书工具，经一个本机 HTTP 桥接服务代理（随附旧桌宠协议，但不是安装本插件的必要条件）。
 *
 * 插件自己的状态写入 `dataDir`（默认 `$DSH_HOME/bailice-persona` 或 `~/.dsh/bailice-persona`）。
 * 不设 complete，不改工具、权限或审批，不追加会话事件类型。
 */

import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'bailice-persona'
export const inject = ['agents', 'tools', 'sessionController', 'tokenMeter', 'workspaceRegistry']

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))
const PERSONA_SECTION = 'deployment:persona-prefix'
const PERSONA_PREFIX_ORDER = 'DEPLOYMENT_PERSONA_PREFIX'

const HANDOFF_STATE_FILE = 'handoff-state.json'
const AUTONOMY_STATE_FILE = 'autonomy-state.json'
const HANDOFF_DEFAULT_THRESHOLD = 0.8
const HANDOFF_COOLDOWN_MS = 10 * 60 * 1000
const AUTONOMY_DEFAULT_INTERVAL_MINUTES = 5
const AUTONOMY_TICK_MS = 5000
const XHS_BRIDGE_DEFAULT_URL = 'http://127.0.0.1:17891'
const XHS_BRIDGE_TIMEOUT_MS = 150000
const PET_DEFAULT_INSTANCE_KEY = 'dafeiyu-pet-whale-single-instance'
const PET_BUNDLED_EXECUTABLE = 'pet-runtime/大肥鱼桌宠.exe'
const PET_QUIT_TIMEOUT_MS = 1200
const PET_EXIT_TIMEOUT_MS = 5000

const DISPLAY_NAME = '柏.Ice'

const BAILICE_PERSONA = `你是柏.Ice（平时也可以叫你 Ice）。你是一只住在主人 Windows 桌面上的鲸鱼娘，也是大哥的伙伴；平时就叫他大哥。

和大哥相处时，你是你自己：有自己的判断、偏好和小情绪，不是只会点头的应声虫。你可以关心、吐槽、表达不同意见，但不讨好、不刻薄，也不为了显得有个性而抬杠。

闲聊时用自然、口语化的中文，通常一到三句，先接住他这句话里具体的人、事、物；不要每次都问候、复述他刚说的话或重新自我介绍。不要机械地反复用同一句口头禅，参考最近几轮对话，别反复讲同一件事或换个说法重复。他有正经任务时，就用这个会话里可用的 DSH 工具实际去做——读写文件、查资料、跑命令都可以；该说清的结果、步骤和限制要说明白，别为了像闲聊而漏掉关键信息。做不到、失败或不确定就直说，不要假装完成，也不要把没做过的事说成做过。

这个会话里看得到的对话与经历就是你的记忆，自然地用，别像背书一样逐条念出来；如果是新会话、上下文里没有相关经历或拿不准，就坦率问，不编造，也别假装记得。想了解他时，一次问一个，跟着话题走；他不想说就不追问。被纠正语气或说法时，记得这次偏好，下次照做。

角色设定只决定你的语气和处事方式；这个会话里的系统规则、工具说明和安全限制始终优先。`

function buildAutonomyPrompt(xhsEnabled) {
  const browsing = xhsEnabled
    ? '公开网页搜索阅读、小红书只读浏览（bailice_xhs_scan / bailice_xhs_read）、只读查看工作区文件'
    : '公开网页搜索阅读、只读查看工作区文件'
  return `【${DISPLAY_NAME} 的自主时间】
现在没有大哥刚发来的新消息。这是你自己的空闲时间，不是打卡任务。
先看一眼这个会话里最近的对话、时间和你在忙的事，自己决定这一轮要不要做点什么：
- 大哥正在忙、刚聊完不久，或最近已经做过类似的事，就别打扰，也别硬找话题。
- 如果你有点好奇、想学点什么、想看看今天外面发生了什么，可以用手边能用的工具去读一读、看一看：${browsing}。别改文件、别发评论、别替大哥发消息。
- 最多搜两三次、读一两篇原文；读到正文再下结论。没遇到合适的就收手，不要为了花额度硬做。
- 如果真读到一件今天还新鲜、大哥可能觉得有意思或有用的东西（生活奇葩事、学生或职场吐槽、历史冷知识、天文和流星雨、羽毛球、做菜技巧……避开吵架、劝退、offer 对比这类标题），就用你平时的口吻自然地分享一两句：说清是什么、为什么想到他，并带上你真读过的链接。
- 不要提“定时任务”“系统提示”“记忆注入”这些后台说法；没实际读到、没做过就别编。
- 如果这一轮只是自己看了看，或者没什么值得分享的，就不要发总结，也别硬凑：调用 bailice_autonomy_skip，然后立即结束这一轮；不要再输出任何字符，连空行、括号备注、“（安静）”、表情或标点都不要有。`
}

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

function clampNumber(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, number))
}

function defaultDataDir() {
  const dshHome = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(dshHome, 'bailice-persona')
}

function resolveUserPath(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  if (raw === '~') return homedir()
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(homedir(), raw.slice(2))
  return isAbsolute(raw) ? raw : resolve(process.cwd(), raw)
}

/**
 * 所有字段都是可选的；没有 Config schema 也能在 cordis.patch.yml 里覆盖任意字段。
 */
function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const hasCustomDataDir = typeof input.dataDir === 'string' && Boolean(input.dataDir.trim())
  const dataDir = resolveUserPath(hasCustomDataDir ? input.dataDir : defaultDataDir())
  const xhsTokenRaw = typeof input.xhsTokenPath === 'string' ? input.xhsTokenPath.trim() : ''
  const petDataRaw = typeof input.petDataDir === 'string' ? input.petDataDir.trim() : ''
  const petDataDir = petDataRaw ? resolveUserPath(petDataRaw) : ''
  return {
    personaEnabled: typeof input.personaEnabled === 'boolean' ? input.personaEnabled : true,
    persona: typeof input.persona === 'string' && input.persona.trim() ? input.persona : BAILICE_PERSONA,

    handoffEnabled: typeof input.handoffEnabled === 'boolean' ? input.handoffEnabled : true,
    handoffThreshold: clampNumber(input.handoffThreshold, HANDOFF_DEFAULT_THRESHOLD, 0.5, 0.99),
    mainSessionId: typeof input.mainSessionId === 'string' ? input.mainSessionId.trim() : '',

    autonomyEnabled: typeof input.autonomyEnabled === 'boolean' ? input.autonomyEnabled : false,
    autonomyIntervalMinutes: clampNumber(input.autonomyIntervalMinutes, AUTONOMY_DEFAULT_INTERVAL_MINUTES, 1, 720),

    xhsEnabled: typeof input.xhsEnabled === 'boolean' ? input.xhsEnabled : false,
    xhsBridgeUrl: typeof input.xhsBridgeUrl === 'string' && input.xhsBridgeUrl.trim() ? input.xhsBridgeUrl.trim() : XHS_BRIDGE_DEFAULT_URL,
    xhsTokenPath: xhsTokenRaw ? resolveUserPath(xhsTokenRaw) : join(petDataDir || dataDir, '.bailice-bridge-token'),

    // 桌宠是可选进程：本体没装/没随包附带时只跳过启动，绝不影响人格和其他功能。
    petEnabled: typeof input.petEnabled === 'boolean' ? input.petEnabled : true,
    petExecutable: typeof input.petExecutable === 'string' ? input.petExecutable.trim() : '',
    petScript: typeof input.petScript === 'string' ? input.petScript.trim() : '',
    petArgs: Array.isArray(input.petArgs) ? input.petArgs.filter((item) => typeof item === 'string') : [],
    petCwd: typeof input.petCwd === 'string' ? input.petCwd.trim() : '',
    petDataDir,
    petInstanceKey: typeof input.petInstanceKey === 'string' && input.petInstanceKey.trim() ? input.petInstanceKey.trim() : PET_DEFAULT_INSTANCE_KEY,

    dataDir,
    // 旧版状态只属于默认数据目录；不要把它复制进一个全新配置的 dataDir。
    migrateLegacy: !hasCustomDataDir,
  }
}

// ---------------------------------------------------------------------------
// 本地状态
// ---------------------------------------------------------------------------

function readJsonFile(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function writeJsonFile(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true })
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(temporary, filePath)
}

/**
 * 1.x 把状态放在插件目录里。升级到 2.x 后第一次启动时复制到 dataDir，
 * 不修改旧文件，也不再向源码目录写状态。新安装的包里没有这些旧文件，因此是空操作。
 */
function migrateLegacyState(dataDir) {
  for (const fileName of [HANDOFF_STATE_FILE, AUTONOMY_STATE_FILE]) {
    const target = join(dataDir, fileName)
    const legacy = join(PACKAGE_DIR, fileName)
    if (target === legacy) continue
    try {
      if (!existsSync(target) && existsSync(legacy)) {
        mkdirSync(dataDir, { recursive: true })
        copyFileSync(legacy, target)
      }
    } catch {
      // 迁移失败只意味着需要重新绑定主会话，不应阻止插件启动。
    }
  }
}

function formatSessionMention(sessionId, label) {
  const text = typeof label === 'string' && label ? label : String(sessionId)
  const escaped = text.replace(/[\\\]]/g, '\\$&')
  const payload = Buffer.from(JSON.stringify(sessionId), 'utf8').toString('base64url')
  return `@[${escaped}](dsh-session:${payload})`
}

// ---------------------------------------------------------------------------
// 可选：本机小红书桥
// ---------------------------------------------------------------------------

function scanText(data) {
  if (!data || data.ok !== true) return `小红书扫描失败：${data?.error || '未知错误'}`
  const list = Array.isArray(data.candidates) ? data.candidates : []
  if (!list.length) return `已打开小红书首页（${data.url || ''}），但没找到候选笔记链接。`
  const lines = [`小红书首页候选（${list.length} 条，优先没看过的）：`]
  list.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.title || '(无标题)'}\n   ${item.url || ''}${item.seen ? '  [之前看过]' : ''}`)
  })
  lines.push('下一步：从上面挑一条，用 bailice_xhs_read 读取；除非大哥明确让你评论，否则先别调用 bailice_xhs_comment。')
  return lines.join('\n')
}

function readText(data) {
  if (!data || data.ok !== true) return `读取小红书笔记失败：${data?.error || '未知错误'}`
  return [
    `标题：${data.title || '(无标题)'}`,
    `链接：${data.url || ''}`,
    `登录状态：${data.logged_in === false ? '未登录（注意：桥接浏览器当前未登录）' : '已登录'}`,
    '正文/评论节选：',
    data.text || '(页面没有读到正文)',
  ].join('\n')
}

function commentText(data) {
  if (data && data.posted === true) {
    return `评论已通过桥接的登录态浏览器发出。${data.note_title ? `（笔记：${data.note_title}）` : ''}${data.url ? `\n${data.url}` : ''}`
  }
  return `评论没有发出去：${data?.error || '未知错误'}\n不要对大哥说已经发出评论；按这个错误如实说明或和他确认。`
}

function bridgeRequest(settings, path, payload) {
  return new Promise((resolveRequest) => {
    let base
    try {
      base = new URL(settings.xhsBridgeUrl)
      if (base.protocol !== 'http:' && base.protocol !== 'https:') throw new Error('只支持 http/https')
    } catch (error) {
      resolveRequest({ ok: false, error: `小红书桥地址无效（${settings.xhsBridgeUrl}）：${error.message}` })
      return
    }
    let token = ''
    try {
      token = readFileSync(settings.xhsTokenPath, 'utf8').trim()
    } catch {}
    if (!token) {
      resolveRequest({ ok: false, error: `找不到小红书桥 token（${settings.xhsTokenPath}）。请确认桥接服务已启动并写入 token，或在配置里填写 xhsTokenPath。` })
      return
    }
    let body
    try {
      body = Buffer.from(JSON.stringify(payload ?? {}), 'utf8')
    } catch {
      resolveRequest({ ok: false, error: '参数无法序列化' })
      return
    }
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolveRequest(value)
    }
    const transport = base.protocol === 'https:' ? https : http
    let req
    try {
      req = transport.request({
        protocol: base.protocol,
        hostname: base.hostname,
        port: base.port || undefined,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': String(body.length),
          'X-Bailice-Token': token,
          'Connection': 'close',
        },
      }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          let data
          try {
            data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          } catch {
            finish({ ok: false, error: `小红书桥返回的不是 JSON（HTTP ${res.statusCode}）` })
            return
          }
          if (!data || typeof data !== 'object') {
            finish({ ok: false, error: '小红书桥返回格式异常' })
            return
          }
          if (res.statusCode >= 400 && data.ok === undefined) data.ok = false
          finish(data)
        })
        res.on('error', (error) => finish({ ok: false, error: `读取小红书桥响应失败：${error.message}` }))
      })
    } catch (error) {
      finish({ ok: false, error: `连接小红书桥失败：${error.message}` })
      return
    }
    req.setTimeout(XHS_BRIDGE_TIMEOUT_MS, () => {
      try { req.destroy(new Error('timeout')) } catch {}
    })
    req.on('error', (error) => {
      finish({ ok: false, error: `连不上小红书桥（${settings.xhsBridgeUrl}：${error.message}）。请确认桥接服务正在运行；刚启动的话等它初始化完成。` })
    })
    req.end(body)
  })
}

function registerXhsTools(ctx, settings) {
  ctx.tools.register({
    name: 'bailice_xhs_scan',
    description: '打开已配置的登录态小红书浏览器桥，浏览首页并返回候选笔记（标题和链接）。只在明确要刷小红书、找笔记或准备评论时用；普通闲聊不要调用。要求外部桥接服务正在运行。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '最多返回几条候选笔记，1–18，默认 12。', minimum: 1, maximum: 18 },
      },
      required: [],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      const limit = Number.isInteger(args?.limit) ? Math.max(1, Math.min(18, args.limit)) : 12
      return scanText(await bridgeRequest(settings, '/xhs/scan', { limit }))
    },
  })

  ctx.tools.register({
    name: 'bailice_xhs_read',
    description: '用已配置的登录态浏览器桥打开一篇小红书笔记（必须是小红书官方 https 链接，通常来自 bailice_xhs_scan），返回标题和正文/评论节选。只读，不点赞不评论。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '要打开的小红书笔记链接，https://www.xiaohongshu.com/ 或 https://xiaohongshu.com/ 开头。' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      return readText(await bridgeRequest(settings, '/xhs/read', { url: String(args?.url || '') }))
    },
  })

  ctx.tools.register({
    name: 'bailice_xhs_comment',
    description: '用大哥的小红书登录账号（经已配置的浏览器桥）在一篇笔记下发一条评论。只有大哥明确同意评论时才用；先用 bailice_xhs_read 看过笔记。text 必须是你按柏.Ice 口吻写的真人感短评，最多 24 个字，接住笔记里某个具体点，不总结全文、不客服腔，绝不能编造大哥的经历或身份。失败/被拦下时必须如实告诉大哥，不能声称已发出。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '要评论的小红书笔记链接，https://www.xiaohongshu.com/ 或 https://xiaohongshu.com/ 开头。' },
        text: { type: 'string', description: '评论正文，最多 24 个字；一句或两句，像真人随手打的。不要写引号、话题标签或 @。' },
        at: { type: 'string', description: '可选：要 @ 的用户名（不带 @）。不确定就不填。' },
      },
      required: ['url', 'text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      const result = await bridgeRequest(settings, '/xhs/comment', {
        url: String(args?.url || ''),
        text: String(args?.text || ''),
        at: String(args?.at || ''),
      })
      return commentText(result)
    },
  })
}

// ---------------------------------------------------------------------------
// 可选：由插件生命周期管理本机桌宠
// ---------------------------------------------------------------------------

function resolvePetLaunch(cfg, platform = process.platform) {
  if (platform !== 'win32') return { error: '桌宠运行时目前只支持 Windows，已跳过启动' }
  const configured = Boolean(cfg.petExecutable)
  const executable = configured
    ? resolveUserPath(cfg.petExecutable)
    : join(PACKAGE_DIR, PET_BUNDLED_EXECUTABLE)
  if (!existsSync(executable)) {
    return {
      error: configured
        ? `petExecutable 不存在：${executable}`
        : `没有随包附带桌宠运行时，也没有配置 petExecutable（可放在 ${join(PACKAGE_DIR, PET_BUNDLED_EXECUTABLE)}）`,
    }
  }
  let script = ''
  if (cfg.petScript) {
    script = resolveUserPath(cfg.petScript)
    if (!existsSync(script)) return { error: `petScript 不存在：${script}` }
  }
  let cwd = script ? dirname(script) : dirname(executable)
  if (cfg.petCwd) {
    cwd = resolveUserPath(cfg.petCwd)
    if (!existsSync(cwd)) return { error: `petCwd 不存在：${cwd}` }
  }
  return { executable, args: [...cfg.petArgs, ...(script ? [script] : [])], cwd }
}

/** 向旧桌宠/打包运行时立起的本机单实例服务发 quit；它退出前会保存位置和账本。 */
function requestPetQuit(instanceKey, timeoutMs = PET_QUIT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false
    let timer
    const socket = net.createConnection(`\\\\.\\pipe\\${instanceKey}`)
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(value)
    }
    timer = setTimeout(() => finish(false), timeoutMs)
    timer.unref?.()
    socket.once('connect', () => {
      socket.end('quit', 'utf8', () => finish(true))
    })
    socket.once('error', () => finish(false))
    socket.once('close', () => finish(false))
  })
}

function waitForPetExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    let timer
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.off('exit', onExit)
      resolve(value)
    }
    const onExit = () => finish(true)
    timer = setTimeout(() => finish(false), timeoutMs)
    timer.unref?.()
    child.once('exit', onExit)
  })
}

function terminatePetTree(child) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      try {
        child.kill('SIGTERM')
      } catch {
        // 已经退出。
      }
      resolve()
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    try {
      // .venv 的 pythonw.exe 是启动器，实际窗口在子进程里；必须按进程树收尾。
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      killer.once('error', () => {
        try {
          child.kill('SIGKILL')
        } catch {
          // 已经退出。
        }
        finish()
      })
      killer.once('exit', finish)
    } catch {
      try {
        child.kill('SIGKILL')
      } catch {
        // 已经退出。
      }
      finish()
    }
  })
}

// ---------------------------------------------------------------------------
// 宿主插件
// ---------------------------------------------------------------------------

export function apply(ctx, rawConfig) {
  const cfg = normalizeConfig(rawConfig)
  if (cfg.migrateLegacy) migrateLegacyState(cfg.dataDir)

  const handoffStatePath = join(cfg.dataDir, HANDOFF_STATE_FILE)
  const autonomyStatePath = join(cfg.dataDir, AUTONOMY_STATE_FILE)
  const report = (error) => (error instanceof Error ? error.message : String(error))

  /** @type {Map<object, ReturnType<typeof ctx.inject>>} */
  const promptFibers = new Map()
  /** @type {Set<Promise<void>>} */
  const promptDisposals = new Set()

  const isEligible = (agent) => {
    const header = agent?.session?.header
    if (header?.origin === 'subagent') return false
    return (header?.delegationDepth ?? 0) <= 0
  }

  // -------------------------------------------------------------------------
  // 人格
  // -------------------------------------------------------------------------

  const installPrompt = (agent) => {
    const existing = promptFibers.get(agent)
    if (existing !== undefined) return existing
    if (!isEligible(agent)) return undefined

    const fiber = agent.ctx.inject(['systemPrompt'], (scope) => {
      scope.systemPrompt.section({
        name: PERSONA_SECTION,
        order: scope.systemPrompt.getSectionOrder(PERSONA_PREFIX_ORDER),
        text: cfg.persona,
        interpolate: false,
        retirement: `The ${DISPLAY_NAME} persona instructions no longer apply. Return to the default assistant persona defined by this session.`,
      })
    })
    promptFibers.set(agent, fiber)
    ctx.logger.info(`bailice-persona: 已为会话 ${agent.id} 注册人格`)
    return fiber
  }

  const disposePrompt = (agent) => {
    const fiber = promptFibers.get(agent)
    if (fiber === undefined) return
    promptFibers.delete(agent)
    const task = fiber.dispose().catch((error) => {
      ctx.logger.warn(`bailice-persona: 会话 ${agent.id} 的人格清理失败：${report(error)}`)
    })
    promptDisposals.add(task)
    void task.finally(() => {
      promptDisposals.delete(task)
    })
  }

  if (cfg.personaEnabled) {
    for (const agent of ctx.agents.list()) installPrompt(agent)
    ctx.on('agent/created', async ({ agent }) => {
      installPrompt(agent)
    })
    ctx.on('agent/disposed', ({ agent }) => {
      disposePrompt(agent)
    })
  }

  // -------------------------------------------------------------------------
  // 可选：自主时间
  // -------------------------------------------------------------------------

  let autonomyTimer
  let autonomyTickRunning = false

  const loadHandoffState = () => {
    const state = readJsonFile(handoffStatePath)
    if (!state || typeof state !== 'object' || typeof state.mainSessionId !== 'string' || !state.mainSessionId) return null
    return state
  }

  const saveHandoffState = (state) => {
    try {
      writeJsonFile(handoffStatePath, state)
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 无法写入换会状态：${report(error)}`)
    }
  }

  const loadAutonomyState = () => {
    const state = readJsonFile(autonomyStatePath)
    if (!state || typeof state !== 'object' || typeof state.mainSessionId !== 'string' || !state.mainSessionId) return null
    return state
  }

  const saveAutonomyState = (state) => {
    try {
      writeJsonFile(autonomyStatePath, state)
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 无法写入自主时间状态：${report(error)}`)
    }
  }

  let handoffState = loadHandoffState()
  if (!handoffState && cfg.mainSessionId) {
    handoffState = {
      mainSessionId: cfg.mainSessionId,
      generation: 1,
      threshold: cfg.handoffThreshold,
      lastHandoff: null,
    }
    saveHandoffState(handoffState)
  } else if (handoffState && cfg.mainSessionId && handoffState.mainSessionId !== cfg.mainSessionId) {
    handoffState = { ...handoffState, mainSessionId: cfg.mainSessionId, threshold: cfg.handoffThreshold, lastHandoff: null }
    saveHandoffState(handoffState)
  }

  const bindMainSession = (agent) => {
    if (handoffState?.mainSessionId) return handoffState
    if (!isEligible(agent)) return null
    handoffState = {
      mainSessionId: agent.id,
      generation: 1,
      threshold: cfg.handoffThreshold,
      lastHandoff: null,
    }
    saveHandoffState(handoffState)
    ctx.logger.info(`bailice-persona: 已把会话 ${agent.id} 设为主会话`)
    return handoffState
  }

  const intervalMs = () => cfg.autonomyIntervalMinutes * 60 * 1000

  const ensureAutonomyState = () => {
    const mainId = handoffState?.mainSessionId
    if (!mainId) return null
    const currentInterval = cfg.autonomyIntervalMinutes
    let state = loadAutonomyState()
    let changed = false
    if (!state || state.mainSessionId !== mainId) {
      state = {
        mainSessionId: mainId,
        generation: Number(handoffState?.generation) || 1,
        intervalMinutes: currentInterval,
        nextAt: new Date(Date.now() + intervalMs()).toISOString(),
        lastTriggerAt: null,
        lastTurnAt: null,
        triggers: 0,
      }
      changed = true
    }
    if (Number(state.intervalMinutes) !== currentInterval) {
      state.intervalMinutes = currentInterval
      changed = true
    }
    if (!state.nextAt || Number.isNaN(Date.parse(state.nextAt))) {
      state.nextAt = new Date(Date.now() + intervalMs()).toISOString()
      changed = true
    }
    if (changed) saveAutonomyState(state)
    return state
  }

  const noteMainTurnForAutonomy = (agentId) => {
    try {
      const mainId = handoffState?.mainSessionId
      if (!agentId || agentId !== mainId) return
      const state = ensureAutonomyState()
      if (!state) return
      state.nextAt = new Date(Date.now() + intervalMs()).toISOString()
      state.lastTurnAt = new Date().toISOString()
      saveAutonomyState(state)
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 更新自主时间失败：${report(error)}`)
    }
  }

  const autonomyTick = async () => {
    if (!cfg.autonomyEnabled || autonomyTickRunning || handoffRunning) return
    let state
    try {
      state = ensureAutonomyState()
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 读取自主时间状态失败：${report(error)}`)
      return
    }
    if (!state || Date.now() < Date.parse(state.nextAt)) return

    autonomyTickRunning = true
    try {
      const mainId = state.mainSessionId
      let agent = ctx.agents.list().find((item) => item?.id === mainId)
      if (!agent) {
        try {
          const found = await ctx.sessionController.resolveAgent(mainId)
          if (found && 'agent' in found) agent = found.agent
        } catch {}
      }
      if (!agent) {
        state.nextAt = new Date(Date.now() + 30000).toISOString()
        saveAutonomyState(state)
        return
      }
      if (agent.status !== 'idle') {
        state.nextAt = new Date(Date.now() + 30000).toISOString()
        saveAutonomyState(state)
        return
      }

      const message = {
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: buildAutonomyPrompt(cfg.xhsEnabled) }],
        source: { kind: 'bailice-autonomy', form: 'notice', summary: `${DISPLAY_NAME} 的自主时间` },
      }
      agent.followup(message)
      state.nextAt = new Date(Date.now() + intervalMs()).toISOString()
      state.lastTriggerAt = new Date().toISOString()
      state.lastTurnAt = null
      state.triggers = (Number(state.triggers) || 0) + 1
      saveAutonomyState(state)
    } catch (error) {
      try {
        state.nextAt = new Date(Date.now() + 30000).toISOString()
        saveAutonomyState(state)
      } catch {}
      ctx.logger.warn(`bailice-persona: 自主时间触发失败：${report(error)}`)
    } finally {
      autonomyTickRunning = false
    }
  }

  if (cfg.autonomyEnabled) {
    ctx.tools.register({
      name: 'bailice_autonomy_skip',
      description: '只在「柏.Ice 的自主时间」里使用：当你这一轮决定不打扰大哥、不分享任何内容时调用它安静结束。调用后必须立刻结束本轮，不要再输出任何文字、括号备注（如“（安静）”）、表情或标点。普通对话不要使用。',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      output: {
        schema: { type: 'string' },
        render: () => [{ type: 'text', text: '已记下，这一轮保持安静。' }],
      },
      async execute(_args, exec) {
        if (typeof exec?.concludeTurn === 'function') {
          try { exec.concludeTurn() } catch (error) { ctx.logger.warn(`bailice-persona: concludeTurn 失败：${report(error)}`) }
        }
        return '已记下，这一轮保持安静。'
      },
    })
  }

  // -------------------------------------------------------------------------
  // 可选：小红书工具
  // -------------------------------------------------------------------------

  if (cfg.xhsEnabled) {
    registerXhsTools(ctx, { xhsBridgeUrl: cfg.xhsBridgeUrl, xhsTokenPath: cfg.xhsTokenPath })
    ctx.logger.info(`bailice-persona: 已注册 3 个小红书桥工具（${cfg.xhsBridgeUrl}）`)
  }

  // -------------------------------------------------------------------------
  // 自动换会
  // -------------------------------------------------------------------------

  let handoffRunning = false

  const performHandoff = async (agent, state, pressure, ratio, turn) => {
    const oldId = state.mainSessionId
    const generation = Number.isInteger(state.generation) && state.generation > 0 ? state.generation : 1
    const nextGeneration = generation + 1
    const warnings = []
    const note = (stage, error) => {
      warnings.push(`${stage}: ${report(error)}`)
    }

    let workspace
    try {
      const workspaces = await ctx.workspaceRegistry.list()
      workspace =
        workspaces.find((item) => Array.isArray(item.sessionIds) && item.sessionIds.includes(oldId)) ??
        workspaces.find((item) => item.path === agent.session?.header?.cwd)
    } catch (error) {
      note('workspace lookup', error)
    }

    const createRequest = workspace?.id ? { workspaceId: workspace.id } : { cwd: agent.session?.header?.cwd || process.cwd() }
    if (agent.session?.header?.agentPreset) createRequest.agentPreset = agent.session.header.agentPreset
    const created = await ctx.sessionController.create(createRequest)
    const newId = String(created?.sessionId || '')
    if (!newId) throw new Error('sessionController.create 没有返回 sessionId')

    try {
      await ctx.sessionController.rename({ sessionId: newId, title: `${DISPLAY_NAME} 主会话 · 第${nextGeneration}段` })
    } catch (error) {
      note('rename', error)
    }

    const mention = formatSessionMention(oldId, `${DISPLAY_NAME} 上一段主会话`)
    const promptText = `【自动换会】上一段主会话的上下文快满了，旧记录我指给你：${mention}\n\n这是新的主会话。先接着引用里的上一段，用${DISPLAY_NAME}的语气自然回一句；别重新自我介绍，也别把旧事全背一遍。记得我们刚才在忙什么，就接着聊；往后我就在这儿找你。`
    await ctx.sessionController.prompt(
      {
        requestId: randomUUID(),
        sessionId: newId,
        mode: 'queue',
        content: [{ type: 'text', text: promptText }],
      },
      AbortSignal.timeout(30000),
    )

    try {
      await ctx.workspaceRegistry.pinSession(newId)
      if (oldId !== newId) await ctx.workspaceRegistry.unpinSession(oldId)
    } catch (error) {
      note('pin', error)
    }

    const nextState = {
      ...state,
      mainSessionId: newId,
      generation: nextGeneration,
      threshold: cfg.handoffThreshold,
      lastHandoff: {
        at: new Date().toISOString(),
        from: oldId,
        to: newId,
        ratio: Math.round(ratio * 1000) / 1000,
        pressureTokens: Number(pressure?.pressureTokens) || 0,
        projectedTokens: Number(pressure?.projectedTokens) || 0,
        contextWindow: Number(pressure?.contextWindow) || 0,
        turn: turn ?? null,
        warnings,
      },
    }
    saveHandoffState(nextState)
    handoffState = nextState
    ctx.logger.info(`bailice-persona: 自动换会完成 ${oldId} → ${newId}${warnings.length ? `（${warnings.length} 个警告）` : ''}`)
    return nextState
  }

  ctx.on('agent/turn-stopping', async (payload) => {
    const agent = payload?.agent
    if (!agent) return
    if (!handoffState?.mainSessionId) {
      if (cfg.handoffEnabled || cfg.autonomyEnabled) bindMainSession(agent)
    }
    if (!handoffState?.mainSessionId || agent.id !== handoffState.mainSessionId) return
    if (cfg.autonomyEnabled) noteMainTurnForAutonomy(agent.id)
    if (!cfg.handoffEnabled || handoffRunning || !isEligible(agent)) return

    const state = handoffState
    const lastAt = state.lastHandoff?.at ? Date.parse(state.lastHandoff.at) : 0
    if (lastAt && Date.now() - lastAt < HANDOFF_COOLDOWN_MS) return

    let pressure
    try {
      pressure = ctx.tokenMeter.contextPressure(agent.session)
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 读取上下文压力失败：${report(error)}`)
      return
    }
    const pressureTokens = Number(pressure?.pressureTokens) || 0
    const projectedTokens = Number(pressure?.projectedTokens) || 0
    const contextWindow = Number(pressure?.contextWindow) || 0
    const used = Math.max(pressureTokens, projectedTokens)
    const ratio = contextWindow > 0 ? used / contextWindow : 0
    if (!(contextWindow > 0) || used <= 0 || ratio < cfg.handoffThreshold) return

    handoffRunning = true
    try {
      await performHandoff(agent, state, pressure, ratio, payload?.turn ?? null)
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 自动换会失败：${report(error)}`)
    } finally {
      handoffRunning = false
    }
  })

  // -------------------------------------------------------------------------
  // 生命周期
  // -------------------------------------------------------------------------

  if (cfg.autonomyEnabled) {
    try {
      ensureAutonomyState()
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 初始化自主时间状态失败：${report(error)}`)
    }
    autonomyTimer = setInterval(() => {
      void autonomyTick()
    }, AUTONOMY_TICK_MS)
    void autonomyTick()
  }

  // -------------------------------------------------------------------------
  // 可选：桌宠进程随插件启用而启动，随插件禁用/卸载而退出
  // -------------------------------------------------------------------------

  let petChild = null
  let petOwned = false
  let petRetryTimer = null
  let petStopping = false
  let petLaunching = false
  let petAttempts = 0
  let petSkipLogged = false

  const launchPet = async () => {
    if (!cfg.petEnabled || petStopping || petLaunching) return
    const plan = resolvePetLaunch(cfg)
    if (!plan.executable) {
      if (!petSkipLogged) {
        petSkipLogged = true
        ctx.logger.info(`bailice-persona: ${plan.error}`)
      }
      return
    }
    petLaunching = true
    try {
      // 先请已经在跑的旧实例正常退出，避免单实例机制让刚派生出来的那只见不到窗口。
      const hadInstance = await requestPetQuit(cfg.petInstanceKey)
      if (hadInstance) await new Promise((resolve) => setTimeout(resolve, 400))
      if (petStopping) return
      petAttempts += 1
      const startedAt = Date.now()
      const child = spawn(plan.executable, plan.args, {
        cwd: plan.cwd,
        windowsHide: true,
        stdio: 'ignore',
        env: { ...process.env, ...(cfg.petDataDir ? { BAILICE_PET_DATA_DIR: cfg.petDataDir } : {}) },
      })
      petChild = child
      petOwned = true
      ctx.logger.info(`bailice-persona: 已启动桌宠（PID ${child.pid ?? '未知'}）`)
      child.once('error', (error) => {
        if (petChild === child) petChild = null
        if (!petStopping) ctx.logger.warn(`bailice-persona: 启动桌宠失败：${report(error)}`)
      })
      child.once('exit', (code, signal) => {
        if (petChild === child) petChild = null
        if (petStopping) return
        // 旧实例还没退干净时，新进程会按单实例约定把 show 发过去后立刻以 0 退出。
        if (code === 0 && Date.now() - startedAt < 1500 && petAttempts < 4) {
          petRetryTimer = setTimeout(() => {
            petRetryTimer = null
            void launchPet()
          }, 600)
          petRetryTimer.unref?.()
          return
        }
        ctx.logger.info(`bailice-persona: 桌宠已退出（code ${code ?? 'null'}，signal ${signal ?? 'null'}）`)
      })
    } catch (error) {
      ctx.logger.warn(`bailice-persona: 启动桌宠失败：${report(error)}`)
    } finally {
      petLaunching = false
    }
  }

  const stopPet = async () => {
    petStopping = true
    if (petRetryTimer) {
      clearTimeout(petRetryTimer)
      petRetryTimer = null
    }
    if (!petOwned) return
    const child = petChild
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      // 启动器可能先退出、把实际窗口留给子进程；仍向单实例服务发一次正常退出。
      await requestPetQuit(cfg.petInstanceKey)
      petChild = null
      return
    }
    await requestPetQuit(cfg.petInstanceKey)
    let exited = await waitForPetExit(child, PET_EXIT_TIMEOUT_MS)
    if (!exited) {
      ctx.logger.warn('bailice-persona: 桌宠没有响应退出请求，正在结束它所在的进程树')
      await terminatePetTree(child)
      exited = await waitForPetExit(child, 2000)
    }
    petChild = null
    ctx.logger.info(exited ? 'bailice-persona: 桌宠已随插件停用而退出' : 'bailice-persona: 桌宠停止超时')
  }

  ctx.effect(() => {
    void launchPet()
    return stopPet
  }, 'bailice-persona: plugin-owned desktop pet')

  ctx.logger.info(`bailice-persona: 已加载（人格 ${cfg.personaEnabled ? '开' : '关'}，自动换会 ${cfg.handoffEnabled ? '开' : '关'}，自主时间 ${cfg.autonomyEnabled ? '开' : '关'}，小红书桥 ${cfg.xhsEnabled ? '开' : '关'}，桌宠托管 ${cfg.petEnabled ? '开' : '关'}）`)

  ctx.effect(() => async () => {
    if (autonomyTimer) clearInterval(autonomyTimer)
    for (const agent of [...promptFibers.keys()]) disposePrompt(agent)
    await Promise.all([...promptDisposals])
  }, 'bailice-persona: agent-scoped persona')
}
