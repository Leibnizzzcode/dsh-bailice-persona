import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

function makeHarness() {
  const dataDir = mkdtempSync(join(tmpdir(), 'bailice-persona-test-'))
  const tools = []
  const handlers = new Map()
  const cleanups = []
  const promptSections = []
  const agents = []
  const created = []
  const renamed = []
  const prompted = []
  const pinned = []
  const unpinned = []
  const followups = []
  const logs = []
  let pressure = { pressureTokens: 0, projectedTokens: 0, contextWindow: 100000 }
  let createdCount = 0

  const ctx = {
    logger: {
      info: (message) => logs.push(['info', message]),
      warn: (message) => logs.push(['warn', message]),
    },
    agents: { list: () => agents },
    tools: { register: (tool) => tools.push(tool) },
    on: (event, handler) => {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(handler)
    },
    effect: (fn) => cleanups.push(fn()),
    tokenMeter: { contextPressure: () => pressure },
    sessionController: {
      create: async (request) => {
        created.push(request)
        createdCount += 1
        return { sessionId: `new-${createdCount}` }
      },
      rename: async (request) => renamed.push(request),
      prompt: async (request) => prompted.push(request),
      resolveAgent: async (id) => {
        const agent = agents.find((item) => item.id === id)
        return agent ? { agent } : undefined
      },
    },
    workspaceRegistry: {
      list: async () => [{ id: 'workspace-1', path: 'D:\\work', sessionIds: [] }],
      pinSession: async (id) => pinned.push(id),
      unpinSession: async (id) => unpinned.push(id),
    },
  }

  function makeAgent(id, options = {}) {
    const sections = []
    let disposed = false
    const agent = {
      id,
      status: options.status || 'idle',
      session: {
        header: {
          cwd: options.cwd || 'D:\\work',
          origin: options.origin || 'user',
          delegationDepth: options.depth || 0,
          agentPreset: options.agentPreset || 'default',
        },
      },
      _sections: sections,
      _disposed: () => disposed,
      followup(message) {
        followups.push({ id, message })
      },
      ctx: {
        inject(_services, callback) {
          const scope = {
            systemPrompt: {
              getSectionOrder: () => 0,
              section: (section) => sections.push(section),
            },
          }
          callback(scope)
          return {
            dispose: async () => {
              disposed = true
            },
          }
        },
      },
    }
    if (options.register !== false) agents.push(agent)
    return agent
  }

  return {
    ctx,
    dataDir,
    tools,
    agents,
    created,
    renamed,
    prompted,
    pinned,
    unpinned,
    followups,
    logs,
    makeAgent,
    setPressure: (value) => {
      pressure = { pressureTokens: 0, projectedTokens: 0, contextWindow: 100000, ...value }
    },
    emit: async (event, payload) => {
      for (const handler of handlers.get(event) || []) await handler(payload)
    },
    cleanup: async () => {
      for (const item of cleanups) if (typeof item === 'function') await item()
      rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

test('persona is installed only on top-level agents and disposed cleanly', async () => {
  const harness = makeHarness()
  try {
    apply(harness.ctx, { dataDir: harness.dataDir })
    const main = harness.makeAgent('main')
    await harness.emit('agent/created', { agent: main })
    assert.equal(main._sections.length, 1)
    assert.equal(main._sections[0].name, 'deployment:persona-prefix')
    assert.equal(main._sections[0].interpolate, false)
    assert.match(main._sections[0].text, /鲸鱼娘/)
    assert.match(main._sections[0].text, /不要假装完成/)
    const subagent = harness.makeAgent('sub', { origin: 'subagent' })
    const nested = harness.makeAgent('nested', { depth: 2 })
    await harness.emit('agent/created', { agent: subagent })
    await harness.emit('agent/created', { agent: nested })
    assert.equal(subagent._sections.length, 0)
    assert.equal(nested._sections.length, 0)

    await harness.emit('agent/disposed', { agent: main })
    assert.equal(main._disposed(), true)
  } finally {
    await harness.cleanup()
  }
})

test('persona can be disabled', async () => {
  const harness = makeHarness()
  try {
    apply(harness.ctx, { dataDir: harness.dataDir, personaEnabled: false })
    const main = harness.makeAgent('main')
    await harness.emit('agent/created', { agent: main })
    assert.equal(main._sections.length, 0)
  } finally {
    await harness.cleanup()
  }
})

test('handoff creates a new main session, recalls the old one and respects cooldown', async () => {
  const harness = makeHarness()
  try {
    apply(harness.ctx, { dataDir: harness.dataDir, handoffThreshold: 0.85 })
    const oldAgent = harness.makeAgent('old-session')

    harness.setPressure({ pressureTokens: 50000 })
    await harness.emit('agent/turn-stopping', { agent: oldAgent, turn: 3 })
    assert.equal(harness.created.length, 0)
    let state = JSON.parse(readFileSync(join(harness.dataDir, 'handoff-state.json'), 'utf8'))
    assert.equal(state.mainSessionId, 'old-session')
    assert.equal(state.generation, 1)
    assert.equal(state.threshold, 0.85)

    harness.setPressure({ pressureTokens: 70000, projectedTokens: 88000 })
    await harness.emit('agent/turn-stopping', { agent: oldAgent, turn: 4 })
    assert.equal(harness.created.length, 1)
    assert.deepEqual(harness.created[0], { workspaceId: 'workspace-1', agentPreset: 'default' })
    assert.equal(harness.renamed[0].title, '柏.Ice 主会话 · 第2段')
    assert.equal(harness.prompted.length, 1)
    assert.equal(harness.prompted[0].sessionId, 'new-1')
    const match = harness.prompted[0].content[0].text.match(/dsh-session:([A-Za-z0-9_-]+)/)
    assert.ok(match, 'handoff prompt should contain a native session mention')
    assert.equal(JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8')), 'old-session')
    assert.deepEqual(harness.pinned, ['new-1'])
    assert.deepEqual(harness.unpinned, ['old-session'])
    state = JSON.parse(readFileSync(join(harness.dataDir, 'handoff-state.json'), 'utf8'))
    assert.equal(state.mainSessionId, 'new-1')
    assert.equal(state.generation, 2)
    assert.equal(state.lastHandoff.from, 'old-session')
    assert.equal(state.lastHandoff.to, 'new-1')
    assert.deepEqual(state.lastHandoff.warnings, [])

    // The old agent no longer drives handoff; the new one is in cooldown and must not chain.
    const newAgent = harness.makeAgent('new-1')
    harness.setPressure({ pressureTokens: 99000, projectedTokens: 99000 })
    await harness.emit('agent/turn-stopping', { agent: oldAgent, turn: 5 })
    await harness.emit('agent/turn-stopping', { agent: newAgent, turn: 1 })
    assert.equal(harness.created.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('autonomy is opt-in, triggers the idle main session and supports silent skip', async () => {
  const originalSetInterval = globalThis.setInterval
  const originalClearInterval = globalThis.clearInterval
  let tick
  let cleared = 0
  globalThis.setInterval = (fn) => {
    tick = fn
    return { fakeTimer: true }
  }
  globalThis.clearInterval = () => {
    cleared += 1
  }
  const harness = makeHarness()
  try {
    apply(harness.ctx, { dataDir: harness.dataDir, autonomyEnabled: true, autonomyIntervalMinutes: 1 })
    const skip = harness.tools.find((tool) => tool.name === 'bailice_autonomy_skip')
    assert.ok(skip, 'skip tool should be registered when autonomy is enabled')
    assert.equal(harness.tools.some((tool) => tool.name.startsWith('bailice_xhs_')), false)

    const main = harness.makeAgent('main-session')
    harness.setPressure({ pressureTokens: 1000 })
    await harness.emit('agent/turn-stopping', { agent: main, turn: 1 })
    const statePath = join(harness.dataDir, 'autonomy-state.json')
    const state = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(state.mainSessionId, 'main-session')
    assert.equal(state.triggers, 0)
    assert.ok(Date.parse(state.nextAt) > Date.now())
    state.nextAt = new Date(Date.now() - 1000).toISOString()
    writeFileSync(statePath, JSON.stringify(state), 'utf8')

    await tick()
    assert.equal(harness.followups.length, 1)
    assert.equal(harness.followups[0].id, 'main-session')
    assert.equal(harness.followups[0].message.source.kind, 'bailice-autonomy')
    assert.match(harness.followups[0].message.content[0].text, /自主时间/)
    assert.match(harness.followups[0].message.content[0].text, /bailice_autonomy_skip/)
    const after = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(after.triggers, 1)
    assert.ok(after.lastTriggerAt)

    let concluded = false
    const result = await skip.execute({}, { concludeTurn: () => { concluded = true } })
    assert.equal(concluded, true)
    assert.match(result, /安静/)
  } finally {
    await harness.cleanup()
    assert.equal(cleared, 1)
    globalThis.setInterval = originalSetInterval
    globalThis.clearInterval = originalClearInterval
  }
})

test('xhs tools are opt-in and proxy through the configured token-protected bridge', async () => {
  const received = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      const body = JSON.parse(raw || '{}')
      received.push({ path: req.url, token: req.headers['x-bailice-token'], body })
      res.setHeader('Content-Type', 'application/json')
      if (req.headers['x-bailice-token'] !== 'test-token') {
        res.statusCode = 401
        res.end(JSON.stringify({ ok: false, error: 'bad token' }))
        return
      }
      if (req.url === '/xhs/scan') {
        res.end(JSON.stringify({ ok: true, candidates: [{ title: '窗口里的云', url: 'https://www.xiaohongshu.com/explore/abc' }] }))
      } else if (req.url === '/xhs/read') {
        res.end(JSON.stringify({ ok: true, title: '窗口里的云', url: body.url, logged_in: true, text: '今天的云像鲸鱼。' }))
      } else if (req.url === '/xhs/comment' && body.text === '被拦截') {
        res.end(JSON.stringify({ posted: false, error: '触发风控' }))
      } else {
        res.end(JSON.stringify({ posted: true, url: body.url }))
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const harness = makeHarness()
  try {
    const tokenPath = join(harness.dataDir, 'custom-token.txt')
    writeFileSync(tokenPath, 'test-token\n', 'utf8')
    apply(harness.ctx, {
      dataDir: harness.dataDir,
      xhsEnabled: true,
      xhsBridgeUrl: `http://127.0.0.1:${port}`,
      xhsTokenPath: tokenPath,
    })
    const byName = Object.fromEntries(harness.tools.map((tool) => [tool.name, tool]))
    assert.deepEqual(Object.keys(byName).sort(), ['bailice_xhs_comment', 'bailice_xhs_read', 'bailice_xhs_scan'])
    assert.equal(byName.bailice_autonomy_skip, undefined)

    const scan = await byName.bailice_xhs_scan.execute({ limit: 5 })
    assert.match(scan, /窗口里的云/)
    assert.match(scan, /xiaohongshu\.com\/explore\/abc/)
    assert.deepEqual(received.at(-1).body, { limit: 5 })

    const read = await byName.bailice_xhs_read.execute({ url: 'https://www.xiaohongshu.com/explore/abc' })
    assert.match(read, /今天的云像鲸鱼/)
    assert.match(read, /已登录/)

    const posted = await byName.bailice_xhs_comment.execute({ url: 'https://www.xiaohongshu.com/explore/abc', text: '像鲸鱼一样' })
    assert.match(posted, /评论已通过/)
    assert.equal(received.at(-1).body.text, '像鲸鱼一样')

    const blocked = await byName.bailice_xhs_comment.execute({ url: 'https://www.xiaohongshu.com/explore/abc', text: '被拦截' })
    assert.match(blocked, /评论没有发出去/)
    assert.match(blocked, /触发风控/)
    assert.equal(received.every((item) => item.token === 'test-token'), true)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await harness.cleanup()
  }
})

test('desktop pet starts with the plugin and exits through the single-instance quit bridge on dispose', async () => {
  const markerDir = mkdtempSync(join(tmpdir(), 'bailice-pet-marker-'))
  const readyPath = join(markerDir, 'ready')
  const quitPath = join(markerDir, 'quit')
  const key = `bailice-persona-test-${process.pid}-${Date.now()}`
  const pipePath = '\\\\.\\pipe\\' + key
  const petScript = [
    "const net=require('net'),fs=require('fs');",
    `const pipe=${JSON.stringify(pipePath)};`,
    `const ready=${JSON.stringify(readyPath)},quit=${JSON.stringify(quitPath)};`,
    'const server=net.createServer(sock=>{let buf="";sock.on("data",chunk=>{buf+=chunk;if(buf.includes("quit")){sock.end("bye");server.close();fs.writeFileSync(quit,"quit");setTimeout(()=>process.exit(0),80)}})});',
    'server.listen(pipe,()=>fs.writeFileSync(ready,"ready"));',
    'setInterval(()=>{},1000);',
  ].join('')
  const harness = makeHarness()
  try {
    apply(harness.ctx, {
      dataDir: harness.dataDir,
      petEnabled: true,
      petExecutable: process.execPath,
      petArgs: ['-e', petScript],
      petCwd: markerDir,
      petInstanceKey: key,
    })
    const deadline = Date.now() + 5000
    while (!existsSync(readyPath) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(existsSync(readyPath), true, 'fake pet should have been spawned by the plugin')
    assert.equal(harness.logs.some(([, message]) => message.includes('已启动桌宠')), true)
    await harness.cleanup()
    assert.equal(existsSync(quitPath), true, 'disposing the plugin should send quit to the pet')
    assert.equal(harness.logs.some(([, message]) => message.includes('桌宠已随插件停用而退出')), true)
  } finally {
    rmSync(markerDir, { recursive: true, force: true })
  }
})

test('disabling the desktop pet option neither spawns nor stops unrelated pet processes', async () => {
  const markerDir = mkdtempSync(join(tmpdir(), 'bailice-pet-disabled-'))
  const readyPath = join(markerDir, 'ready')
  const key = `bailice-persona-test-disabled-${process.pid}-${Date.now()}`
  const petScript = [
    "const net=require('net'),fs=require('fs');",
    `const pipe=${JSON.stringify('\\\\.\\pipe\\' + key)};`,
    `net.createServer(()=>{}).listen(pipe,()=>fs.writeFileSync(${JSON.stringify(readyPath)},"ready"));`,
    'setInterval(()=>{},1000);',
  ].join('')
  const harness = makeHarness()
  try {
    apply(harness.ctx, {
      dataDir: harness.dataDir,
      petEnabled: false,
      petExecutable: process.execPath,
      petArgs: ['-e', petScript],
      petInstanceKey: key,
    })
    await new Promise((resolve) => setTimeout(resolve, 500))
    assert.equal(existsSync(readyPath), false)
    assert.equal(harness.logs.some(([, message]) => message.includes('已启动桌宠')), false)
  } finally {
    await harness.cleanup()
    rmSync(markerDir, { recursive: true, force: true })
  }
})
