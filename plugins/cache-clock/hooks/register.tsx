import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

const GREEN = 'success'
const AMBER = 'warning'
const RED = 'error'
const MINUTE = 60_000
// Cache dài (>= 1 giờ, thường là tài khoản Claude): ping rất rẻ (~0,1N mỗi giờ so với ~2N khi để nguội),
// nên mặc định giữ 2 giờ. Cache ngắn (5 phút, API key): 40 phút ping tốn ngang một lần nạp lại, nên dừng ở đó.
const LONG_CACHE_MS = 60 * MINUTE
const DEFAULT_KEEP_MS = 40 * MINUTE
const DEFAULT_LONG_KEEP_MS = 120 * MINUTE
// Không bao giờ giữ ấm quá mức này, dù gõ gì.
const MAX_KEEP_MS = 8 * 60 * MINUTE
const CANCEL = 'Huỷ'
// Giá tương đối so với giá input thường: đọc cache 0,1; viết lại cache 5 phút 1,25; viết lại cache 1 giờ 2.
const READ_COST = 0.1
const LONG_CACHE_COST = 2
const SHORT_CACHE_COST = 1.25
const TICK_MS = 1000
// The countdown redraws every second only near the end; before that, every 15 seconds is enough.
const CLOSE_MS = 2 * MINUTE
const CALM_REDRAW_MS = 15_000
const PING = 'Cache keep-alive. Reply with the single word: ok'

const ttlMs = atom({ plugin: 'cache-clock', key: 'ttlMs' } as const, 0)
const ttlLabel = atom({ plugin: 'cache-clock', key: 'ttlLabel' } as const, '')
const lastRequestAt = atom({ plugin: 'cache-clock', key: 'lastRequestAt' } as const, 0)
const isTurnRunning = atom({ plugin: 'cache-clock', key: 'isTurnRunning' } as const, false)
const contextTokens = atom({ plugin: 'cache-clock', key: 'contextTokens' } as const, 0)
const keepWarmSince = atom({ plugin: 'cache-clock', key: 'keepWarmSince' } as const, 0)
const keepWarmMs = atom({ plugin: 'cache-clock', key: 'keepWarmMs' } as const, DEFAULT_KEEP_MS)
const pingCount = atom({ plugin: 'cache-clock', key: 'pingCount' } as const, 0)
const lastPing = atom({ plugin: 'cache-clock', key: 'lastPing' } as const, '')
const isHidden = atom({ plugin: 'cache-clock', key: 'isHidden' } as const, false)

const formatClock = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')

  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

// Far from the end the band redraws only every 15 seconds, so it shows whole minutes there, not stale seconds.
const formatLeft = (ms: number) => (ms > CLOSE_MS ? `~${Math.ceil(ms / MINUTE)} phút` : formatClock(ms))

// Số phút trong câu trả lời như '2h (mặc định)', '40 phút', '25', '1h', '1,5h', '1h30' hay '2 giờ'; undefined nếu không hiểu.
export const minutesOf = (answer: string): number | undefined => {
  const text = answer.trim().toLowerCase()
  const hours = /^(\d+(?:[.,]\d+)?)\s*(?:h|gi[^\s\d]{0,3})(?:\s*(\d{1,2}))?/.exec(text)
  const minutes = /^(\d+)/.exec(text)
  const value = hours
    ? Number(hours[1]!.replace(',', '.')) * 60 + (hours[2] ? Number(hours[2]) : 0)
    : minutes
      ? Number(minutes[1])
      : NaN

  return Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), MAX_KEEP_MS / MINUTE) : undefined
}

// 120 -> '2 giờ', 90 -> '1h30', 40 -> '40 phút'.
const formatMinutes = (min: number) =>
  min < 60 ? `${min} phút` : min % 60 === 0 ? `${min / 60} giờ` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`

const defaultKeepMs = (ttl: number) => (ttl >= LONG_CACHE_MS ? DEFAULT_LONG_KEEP_MS : DEFAULT_KEEP_MS)

// Số ping dự kiến khi giữ ấm `length` ms: mỗi ping cách nhau một vòng đời cache trừ biên an toàn.
const pingsFor = (length: number, ttl: number) => Math.floor(length / Math.max(ttl - marginOf(ttl), MINUTE))

// Các mốc đưa ra khi hỏi: chỉ những mốc dài hơn vòng đời cache mới có ping (ngắn hơn thì vô nghĩa).
const choicesFor = (ttl: number, tokens: number) => {
  const minutes = ttl >= LONG_CACHE_MS ? [120, 240, 480] : [40, 15, 60]
  const first = defaultKeepMs(ttl) / MINUTE

  return [
    ...minutes.map(min => {
      const pings = pingsFor(min * MINUTE, ttl)
      const cost = tokens > 0 ? ` ≈ ${formatTokens(Math.round(pings * tokens * READ_COST))} token` : ''
      const text = min >= 60 ? `${min / 60}h` : `${min} phút`

      return `${text}${min === first ? ' (mặc định)' : ''} · ${pings} ping${cost}`
    }),
    CANCEL,
  ]
}

const formatTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`

// The engine hands a mod only four token counts, so the lifetime is read where Anthropic's reply is kept
// whole: the session transcript. Its usage carries `cache_creation.ephemeral_<n>m|h_input_tokens`; the
// lifetime is read off that field's own name (the shortest if a reply holds several). This runs Node,
// reads the transcript's last 2 MB and prints {ms, label}; exit 2 = no transcript, 3 = no cache data yet.
const TTL_SCRIPT = [
  "const fs=require('fs'),path=require('path'),os=require('os');",
  "const id=process.argv[1];",
  "const root=process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude');",
  "const proj=path.join(root,'projects');",
  "let file;",
  "for(const d of fs.readdirSync(proj)){const f=path.join(proj,d,id+'.jsonl');if(fs.existsSync(f)){file=f;break}}",
  "if(!file)process.exit(2);",
  "const size=fs.statSync(file).size,len=Math.min(size,1<<21),buf=Buffer.alloc(len),fd=fs.openSync(file,'r');",
  "fs.readSync(fd,buf,0,len,size-len);fs.closeSync(fd);",
  "for(const l of buf.toString('utf8').split('\\n').reverse()){",
  "if(!l.includes('\"cache_creation\":{'))continue;",
  "try{const j=JSON.parse(l);const c=j.message&&j.message.usage&&j.message.usage.cache_creation;if(!c)continue;",
  "let best;for(const [k,v] of Object.entries(c)){const m=/^ephemeral_(\\d+)(m|h)_input_tokens$/.exec(k);if(!m||!(Number(v)>0))continue;",
  "const ms=Number(m[1])*(m[2]==='h'?3600000:60000);if(!best||ms<best.ms)best={ms,label:m[1]+m[2]}}",
  "if(best){console.log(JSON.stringify(best));process.exit(0)}}catch(e){}}",
  "process.exit(3)",
].join('')

const readTtl = async ($: EngineInterface): Promise<{ ms: number; label: string } | undefined> => {
  try {
    const run = await $.process.run(['node', '-e', TTL_SCRIPT, await $.session.id()], { timeoutMs: 10_000 })

    if (run.exitCode !== 0) {
      return undefined
    }

    const parsed = JSON.parse(run.stdout.trim()) as { ms?: unknown; label?: unknown }

    return typeof parsed.ms === 'number' && parsed.ms > 0 && typeof parsed.label === 'string'
      ? { ms: parsed.ms, label: parsed.label }
      : undefined
  } catch {
    return undefined
  }
}

// Ping this long before the cache runs out: a fifth of the lifetime, at most a minute.
const marginOf = (ttl: number) => Math.min(60_000, Math.floor(ttl * 0.2))

let isPinging = false
// When to next read the cache lifetime from the transcript (0 = not pending), and how often it came back empty.
let detectAt = 0
let detectTries = 0
// When the timer last asked for a redraw.
let drawnAt = 0

const stopKeepWarm = async ($: EngineInterface, why: string) => {
  if ((await read($, keepWarmSince)) === 0) {
    return
  }

  await update($, keepWarmSince, () => 0)
  $.ui.toast(`Đã dừng giữ ấm: ${why}.`)
}

// Bật giữ ấm trong `minutes` phút, hoặc hỏi thời gian nếu chưa gõ. Giữ ấm tốn usage nên không bao giờ tự bật
// mà người dùng chưa chọn thời gian (hoặc nhận mặc định trong câu hỏi).
const startKeepWarm = async ($: EngineInterface, minutes?: number): Promise<string> => {
  const ttl = await read($, ttlMs)
  const last = await read($, lastRequestAt)

  if (ttl === 0 || last === 0) {
    return 'Chưa biết thời hạn cache. Hãy gửi một tin nhắn trước; câu trả lời tiếp theo sẽ cho biết.'
  }

  if ((await $.clock.now()) >= last + ttl) {
    return 'Cache đã nguội rồi, ping chỉ tốn tiền nạp lại. Hãy gửi tin nhắn tiếp theo thay vì giữ ấm.'
  }

  let chosen = minutes

  if (chosen === undefined) {
    const tokens = await read($, contextTokens)
    const isLong = ttl >= LONG_CACHE_MS
    const cold = tokens > 0 ? ` (~${formatTokens(Math.round(tokens * (isLong ? LONG_CACHE_COST : SHORT_CACHE_COST)))} token quy đổi giá thường)` : ''

    try {
      const answer = await $.ui.ask(
        `Lưu ý: cache của bạn sống ${formatClock(ttl)}${isLong ? ' (thường là tài khoản Claude)' : ' (thường là API key)'}. ` +
          `Giữ ấm ngắn hơn mức này thì không có ping nào được gửi. Bạn có muốn duy trì lâu hơn không? ` +
          `Mỗi ping đọc lại cả chat từ cache với giá khoảng 1/10; để nguội rồi nạp lại tốn khoảng gấp ${isLong ? LONG_CACHE_COST : SHORT_CACHE_COST} lần${cold}. ` +
          `Chọn thời gian giữ ấm (hoặc gõ số phút, tối đa ${MAX_KEEP_MS / 60 / MINUTE} giờ):`,
        { options: choicesFor(ttl, tokens), header: 'Giữ ấm' },
      )

      if (answer === CANCEL) {
        return 'Giữ ấm vẫn đang tắt.'
      }

      chosen = minutesOf(answer) ?? defaultKeepMs(ttl) / MINUTE
    } catch (error) {
      return `Giữ ấm vẫn đang tắt (không hỏi được: ${String(error)}). Thử /keep warm 2h để bỏ qua câu hỏi.`
    }
  }

  const now = await $.clock.now()

  if (now >= last + ttl) {
    return 'Cache đã nguội trong lúc bạn chọn. Hãy gửi tin nhắn tiếp theo thay vì giữ ấm.'
  }

  const length = chosen * MINUTE
  const isLongCache = ttl >= length

  await update($, keepWarmMs, () => length)
  await update($, keepWarmSince, () => now)
  await update($, pingCount, () => 0)
  await update($, lastPing, () => '')

  return isLongCache
    ? `Đã bật giữ ấm ${formatMinutes(chosen)}. Cache của bạn sống ${formatClock(ttl)}, dài hơn mức này nên gần như không cần ping nào. Muốn duy trì lâu hơn, gõ /keep warm ${formatMinutes(Math.ceil(ttl / MINUTE) * 2)} (hoặc số phút/giờ khác, tối đa ${MAX_KEEP_MS / 60 / MINUTE} giờ).`
    : `Đã bật giữ ấm ${formatMinutes(chosen)} (~${pingsFor(length, ttl)} ping): ping ẩn được gửi khoảng ${formatClock(marginOf(ttl))} trước khi cache hết hạn. Tự dừng khi bạn gửi tin nhắn hoặc hết giờ.`
}

const ping = async ($: EngineInterface) => {
  isPinging = true

  try {
    const startedAt = await $.clock.now()
    const reply = await $.model.fork({ prompt: PING })

    if (!reply.isAnswered) {
      await stopKeepWarm($, reply.reason === 'nothing-to-fork' ? 'chưa có gì để giữ ấm' : `ping thất bại (${reply.reason})`)

      return
    }

    const read_ = reply.usage.cache_read_input_tokens
    const wrote = reply.usage.cache_creation_input_tokens
    await update($, lastRequestAt, () => startedAt)
    await update($, pingCount, n => n + 1)
    await update($, lastPing, () => `đọc ${formatTokens(read_)}${wrote > 1000 ? `, ghi lại ${formatTokens(wrote)} (cache đã nguội trước đó)` : ''}`)

  } catch (error) {
    await stopKeepWarm($, `ping thất bại (${String(error)})`)
  } finally {
    isPinging = false
  }
}

// A band stacks above whatever the mods beneath it drew, instead of replacing it: Reflect's card and Cache Clock's timer can show together.
const stack = (Box: any, below: unknown, mine: any) =>
  below ? (
    <Box flexDirection="column">
      {mine}
      {below}
    </Box>
  ) : (
    mine
  )

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'keep',
      description: 'keep warm [phút|giờ]: ping chat ngay trước khi cache hết hạn (hỏi thời gian, mặc định 2 giờ với cache 1 giờ). keep off: dừng',
    })
    await $.command.register({
      name: 'keep-warm',
      description: 'Bật/tắt giữ ấm (ping ẩn ngay trước khi prompt cache hết hạn)',
    })

    // A session picked up mid-chat (a reload, a resume) has replies in its transcript already.
    detectAt = (await $.clock.now()) + 1000

    // One clock for the countdown redraw and for the keep-warm pings.
    $.clock.every(TICK_MS, () => {
      void (async () => {
        const last = await read($, lastRequestAt)

        if (last === 0) {
          return
        }

        const at = await $.clock.now()
        const left = last + (await read($, ttlMs)) - at
        // Every second near the end (and once just after it), every 15 seconds before that, never once it is cold.
        const isClose = left <= CLOSE_MS && left > -2 * TICK_MS
        const isDue = at - drawnAt >= (isClose ? TICK_MS : CALM_REDRAW_MS)

        if (left > -2 * TICK_MS && isDue) {
          drawnAt = at
          $.ui.invalidate('ui.render')
        }

        if (detectAt > 0 && at >= detectAt) {
          detectAt = 0
          const found = await readTtl($)

          if (found) {
            await update($, ttlMs, () => found.ms)
            await update($, ttlLabel, () => found.label)
          } else if ((await read($, ttlMs)) === 0 && detectTries < 10) {
            // No cache data in the transcript yet: try again in a few seconds, then give up.
            detectTries += 1
            detectAt = at + 4000
          }
        }

        const since = await read($, keepWarmSince)

        if (since === 0 || isPinging || (await read($, isTurnRunning))) {
          return
        }

        const now = await $.clock.now()

        const length = await read($, keepWarmMs)

        if (now - since >= length) {
          await stopKeepWarm($, `${formatMinutes(Math.round(length / MINUTE))} bạn chọn đã hết`)

          return
        }

        const ttl = await read($, ttlMs)
        const remaining = last + ttl - now

        if (ttl > 0 && remaining > 0 && remaining <= marginOf(ttl)) {
          await ping($)
        } else if (ttl > 0 && remaining <= 0) {
          await stopKeepWarm($, 'cache đã nguội')
        }
      })()
    })

    return next(e)
  })

  on('command.run', { command: 'keep' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()

    // `/keep warm` hỏi thời gian; `/keep warm 25` (phút), `/keep warm 2h` hoặc `/keep warm 1h30` thì không.
    if (arg === 'warm' || arg.startsWith('warm ')) {
      const typed = arg.slice('warm'.length).trim()
      const minutes = typed ? minutesOf(typed) : undefined

      if (typed && minutes === undefined) {
        return { text: 'Hãy nói rõ thời gian, ví dụ /keep warm 40 (phút), /keep warm 2h hoặc /keep warm 1h30.' }
      }

      return { text: await startKeepWarm($, minutes) }
    }

    if (arg === 'off' || arg === 'stop') {
      await stopKeepWarm($, 'bạn đã tắt')

      return { text: 'Đã tắt giữ ấm.' }
    }

    return { text: 'Dùng /keep warm (hỏi thời gian, mặc định 2 giờ với cache 1 giờ), /keep warm 25 để giữ 25 phút, /keep warm 2h để giữ 2 giờ, hoặc /keep off để dừng.' }
  })

  on('command.run', { command: 'keep-warm' }, async $ => {
    if ((await read($, keepWarmSince)) > 0) {
      await stopKeepWarm($, 'bạn đã tắt')

      return { text: 'Đã tắt giữ ấm.' }
    }

    return { text: await startKeepWarm($) }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, isTurnRunning, () => true)
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, isTurnRunning, () => false)
      // The transcript is written a moment after the reply: read the lifetime from it on a later tick.
      detectAt = (await $.clock.now()) + 2000
      detectTries = 0
    }

    return next(e)
  })

  // Your next message ends keep warm.
  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer' && !e.isMeta) {
      await stopKeepWarm($, 'bạn đã gửi tin nhắn')
    }

    return next(e)
  })

  // Each main-thread request refreshes the cache: restart the clock from when it started.
  on('turn.step', async function* ($, e, next) {
    const startedAt = e.agentId === undefined ? await $.clock.now() : 0
    const response = yield* next(e)

    if (e.agentId === undefined) {
      await update($, lastRequestAt, () => startedAt)

      if (response.usage) {
        const u = response.usage
        await update($, contextTokens, () => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens + u.output_tokens)
      }
    }

    return response
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    // Switchboard is optional and its state is not in this mod's contract, so the value is typed here by hand.
    const hiddenBy = ((await $.state.get({ plugin: 'switchboard', key: 'hidden' } as never)).value as string[] | undefined) ?? []

    if (hiddenBy.includes($.plugin.name)) {
      return below
    }

    const last = await read($, lastRequestAt)

    if (last === 0 || e.props.hasSurvey || (await read($, isHidden))) {
      return below
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const ttl = await read($, ttlMs)
    const label = await read($, ttlLabel)
    const since = await read($, keepWarmSince)
    const running = await read($, isTurnRunning)
    const now = await $.clock.now()
    const remaining = last + ttl - now
    const isWarm = ttl > 0 && remaining > 0
    const tokens = await read($, contextTokens)
    const toggle = (
      <Button
        key="keep"
        label={since > 0 ? 'Dừng' : 'Giữ ấm'}
        variant="secondary"
        onPress={async () => {
          if (since > 0) {
            await stopKeepWarm($, 'bạn đã tắt')
          } else {
            $.ui.toast(await startKeepWarm($))
          }
        }}
      />
    )
    const hide = <Button key="hide" label="×" onPress={() => update($, isHidden, () => true)} />

    if (running) {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text dimColor>⏱ Cache đang được dùng khi Claude làm việc</Text>
          {hide}
        </Box>
      ))
    }

    if (ttl === 0) {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text dimColor>⏱ Đồng hồ cache: lượt trả lời này chưa cho biết thời hạn cache</Text>
          {hide}
        </Box>
      ))
    }

    if (!isWarm) {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text color={RED} weight="bold">⏱ Cache đã nguội</Text>
          <Text dimColor>{`tin nhắn tiếp theo sẽ nạp lại khoảng ${formatTokens(tokens)} token với giá đầy đủ`}</Text>
          {hide}
        </Box>
      ))
    }

    const color = remaining > ttl * 0.5 ? GREEN : remaining > 60_000 ? AMBER : RED
    const pings = await read($, pingCount)
    const ping_ = await read($, lastPing)

    return stack(Box, below, (
      <Box flexDirection="column" paddingX={1}>
        <Box gap={1}>
          <Text color={color} weight="bold">{`⏱ Cache còn ấm ${formatLeft(remaining)}`}</Text>
          <Text dimColor>{`(thời hạn ${label})`}</Text>
          {toggle}
          {hide}
        </Box>
        {since > 0 && (
          <Text color={GREEN} wrap="truncate-end">
            {`Đang giữ ấm · dừng sau ${formatLeft((await read($, keepWarmMs)) - (now - since))} · ${pings} ping${ping_ ? ` · lần cuối ${ping_}` : ''}`}
          </Text>
        )}
      </Box>
    ))
  })
}
