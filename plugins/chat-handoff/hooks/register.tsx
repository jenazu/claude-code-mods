import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Reason } from '../types'
import { addDiskChanges, extractFacts, renderFacts } from './facts'
import { redactSecrets } from './redact'

// Hand off once the chat holds this many tokens. Measured as Cache Clock measures it: the prompt tokens
// the next request re-sends (input + cache read + cache write + output of the last main-thread reply).
const TOKEN_LIMIT = 250_000
// A cold cache on a small chat costs next to nothing, so it only counts above this.
const MIN_COLD_TOKENS = 50_000
// How often the triggers are checked.
const TICK_MS = 3000
// Rendered-transcript fallback (used only where the chat cannot be forked): at most this many characters.
const FALLBACK_CHARS = 500_000

const GREEN = 'success'
const AMBER = 'warning'
const RED = 'error'

const status = atom({ plugin: 'chat-handoff', key: 'status' } as const, 'idle' as 'idle' | 'offer' | 'working' | 'ready' | 'failed')
const reason = atom({ plugin: 'chat-handoff', key: 'reason' } as const, '')
const draft = atom({ plugin: 'chat-handoff', key: 'draft' } as const, '')
const savedPath = atom({ plugin: 'chat-handoff', key: 'savedPath' } as const, '')
const words = atom({ plugin: 'chat-handoff', key: 'words' } as const, 0)
const atTurns = atom({ plugin: 'chat-handoff', key: 'atTurns' } as const, 0)
const error = atom({ plugin: 'chat-handoff', key: 'error' } as const, '')
const isHidden = atom({ plugin: 'chat-handoff', key: 'isHidden' } as const, false)
// The commit HEAD pointed at when this chat began, '' outside git: what the chat changed is measured from it.
const startHead = atom({ plugin: 'chat-handoff', key: 'startHead' } as const, '')

const WHY: Record<string, string> = {
  tokens: 'the chat passed 250k tokens',
  cold: 'the cache went cold',
  command: 'you asked for it',
}

const FORK_PROMPT = `Write a handoff for a fresh Claude Code chat that will continue this work. The reader has NOT seen this conversation: it may be a new Claude session, or a teammate picking the task up. This is not a compaction summary. Keep the detail.

Use exactly these markdown headings, in this order:

## Goal
What the user is trying to achieve and why, in their terms, plus what "done" means.

## Context
Everything the reader must know to work here: the project, the setup, the constraints, who and what is involved, relevant background found in the chat.

## Decisions and rules
Each decision made and the reason, and every preference, rule or correction the user gave (quote exact wording where the wording matters). Mark which are locked.

## Progress
Three lists: Done (with the evidence: command output, test result, file, id), In progress (exactly how far), Not started. Name files, paths, commands, ids, numbers and outcomes exactly.

## What was tried and failed
Dead ends and errors, with the cause where known, so the reader does not repeat them.

## Current state
Where the work stands right now: the last action and its result, anything half-done, what is uncommitted or unverified.

## Next steps
A numbered, ordered list. Step 1 must be concrete enough to start immediately. Note dependencies between steps.

## Open questions and blockers
What is unclear, and what needs the user's decision or action.

## Secrets needed
Every token, password, API key or other credential the work needs, by NAME only (for example GITHUB_TOKEN, the database password), with what it is for and where the work expects it (an environment variable, a .env file, a config key). Write "none" if there are none.

Rules:
- NEVER write the value of a token, password, API key, cookie, private key or any other credential, not even partly or masked. Name it and say what it is for.
- Be specific and complete. Never compress a detail into a vague phrase. Keep exact names, paths, numbers, error text and quoted wording.
- Do not invent anything. If something is uncertain, say it is uncertain.
- Mention files, skills, tools and links inline where they matter to the story. Do NOT write full lists of them: appendices listing every file, skill, tool, link and shell command are added automatically after your text.
- Do not call tools. No preamble, no closing remarks, no code fence around the whole answer.
- Write in the language the user used in this chat.`

let isTurnRunning = false
let isWorking = false
let isTokenOffered = false
// The Cache Clock request time a cold offer was made for, so one cold spell offers once.
let coldOfferedFor = 0

const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

const stamp = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')

  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

const formatTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)

// Cache Clock keeps these in $.state; any plugin reads any value. 0 where Cache Clock is not loaded.
const readCache = async ($: EngineInterface) => {
  const last = (await $.state.get({ plugin: 'cache-clock', key: 'lastRequestAt' } as const)).value ?? 0
  const ttl = (await $.state.get({ plugin: 'cache-clock', key: 'ttlMs' } as const)).value ?? 0
  let tokens = (await $.state.get({ plugin: 'cache-clock', key: 'contextTokens' } as const)).value ?? 0

  if (tokens === 0) {
    try {
      tokens = (await $.session.usage()).context.tokens ?? 0
    } catch {
      tokens = 0
    }
  }

  return { last, ttl, tokens }
}

const git = async ($: EngineInterface, argv: string[]) => {
  try {
    const run = await $.process.run(['git', ...argv], { timeoutMs: 8000 })

    return run.exitCode === 0 ? run.stdout.trim() : ''
  } catch {
    return ''
  }
}

const gitOk = async ($: EngineInterface, argv: string[]) => {
  try {
    return (await $.process.run(['git', ...argv], { timeoutMs: 8000 })).exitCode === 0
  } catch {
    return false
  }
}

const renderTranscript =async ($: EngineInterface) => {
  const messages = await $.session.messages()
  const lines = messages.map(m => {
    const uses = m.toolUses.map(u => `[tool ${u.tool} ${JSON.stringify(u.input).slice(0, 300)}${u.text ? ` -> ${u.text.slice(0, 400)}` : ''}]`)

    return `${m.role.toUpperCase()}: ${m.text}${uses.length ? `\n${uses.join('\n')}` : ''}`
  })
  // The fallback hands the transcript to a separate call: take the secrets out before it leaves.
  const all = redactSecrets(lines.join('\n\n'))

  if (all.length <= FALLBACK_CHARS) {
    return all
  }

  const head = Math.floor(FALLBACK_CHARS * 0.2)

  return `${all.slice(0, head)}\n\n[... middle of the chat left out to fit ...]\n\n${all.slice(all.length - (FALLBACK_CHARS - head))}`
}

const indent = (text: string, empty = 'none') => (text ? text.split('\n').map(l => `  ${l}`).join('\n') : `  ${empty}`)

// What git says right now. It is read before the handoff is written and handed to the writer, so a change the
// user committed after the chat last talked about it is not reported as uncommitted.
const readGit = async ($: EngineInterface) => {
  const head = await git($, ['rev-parse', 'HEAD'])
  const since = await read($, startHead)
  const isKnown = since !== '' && head !== '' && (await gitOk($, ['cat-file', '-e', `${since}^{commit}`]))
  const range = isKnown && since !== head ? `${since}..HEAD` : ''

  return {
    top: await git($, ['rev-parse', '--show-toplevel']),
    branch: await git($, ['rev-parse', '--abbrev-ref', 'HEAD']),
    dirty: await git($, ['status', '--short']),
    log: await git($, ['log', '--oneline', '-8']),
    since: isKnown ? since.slice(0, 7) : '',
    // Commits made while this chat ran, each with the files it holds.
    commits: range ? await git($, ['log', '--format=%h %s', '--name-only', range]) : '',
    // Tracked files that differ from the chat's starting commit, committed or not.
    changed: isKnown ? (await git($, ['diff', '--name-only', since])).split('\n').filter(Boolean) : [],
  }
}

type GitState = Awaited<ReturnType<typeof readGit>>

const gitNote = (g: GitState) =>
  g.branch
    ? [
        '',
        'Checked on disk with git just now. Trust this over your memory of the chat, and make "Progress", "Current state" and "Next steps" agree with it:',
        `- branch: ${g.branch}`,
        `- uncommitted changes:\n${indent(g.dirty)}`,
        g.since ? `- commits made since this chat began (at ${g.since}), with their files:\n${indent(g.commits)}` : '- commits made since this chat began: unknown',
        'If a change from the chat is in one of those commits, it is committed (perhaps by the user, outside the chat): say so and do not list committing it as a next step.',
      ].join('\n')
    : ''

const stripFence =(text: string) => text.trim().replace(/^```(?:markdown|md)?\n/, '').replace(/\n```$/, '').trim()

const generate = async ($: EngineInterface, why: Reason) => {
  if (isWorking) {
    return
  }

  isWorking = true
  await update($, status, () => 'working')
  await update($, reason, () => why)
  await update($, error, () => '')
  await update($, isHidden, () => false)

  try {
    const messages = await $.session.messages()

    if (messages.length === 0) {
      // An empty chat is not a failure: nothing to hand off, so no red band.
      await update($, status, () => 'idle')

      if (why === 'command') {
        $.ui.toast('Nothing to hand off yet: this chat is empty.')
      }

      return
    }

    const g = await readGit($)
    const facts = g.top ? addDiskChanges(extractFacts(messages), g.top, g.changed) : extractFacts(messages)
    const cache = await readCache($)
    const prompt = `${FORK_PROMPT}${gitNote(g)}`
    let body = ''
    const forked = await $.model.fork({ prompt })

    if (forked.isAnswered) {
      body = stripFence(forked.text)
    } else if (forked.reason === 'nothing-to-fork') {
      // A resumed or fresh chat has no snapshot to fork: hand the rendered transcript to a separate call.
      const asked = await $.model.complete({
        model: 'sonnet',
        system: prompt,
        prompt: `Here is the whole conversation to hand off:\n\n${await renderTranscript($)}`,
        effort: 'medium',
        timeoutMs: 300_000,
      })

      if (!asked.isAnswered) {
        throw new Error(`the handoff could not be written (${asked.reason})`)
      }

      body = stripFence(asked.text)
    } else {
      throw new Error(`the handoff could not be written (${forked.reason})`)
    }

    const now = await $.clock.now()
    const root = await $.session.root()
    const model = await $.session.model()
    const sessionId = await $.session.id()
    const header = [
      '# Handoff: continue this task in a fresh chat',
      '',
      `Written ${new Date(now).toISOString()} by Claude Code from a chat of about ${formatTokens(cache.tokens)} tokens (${facts.userTurns} user turns). Why now: ${WHY[why]}.`,
      `Project folder: \`${root}\` · Model: ${model} · Original session: \`${sessionId}\``,
      '',
      '## How to use this prompt',
      'You are picking up work another Claude Code session (and its user) stopped partway. You have none of that chat, so everything you need is below.',
      '1. Read it all. Then check the real state before acting: the working tree and files in "Working tree" and the appendices. If this text disagrees with what is on disk, trust the disk and say so.',
      '2. Do not redo what is under "Done". Honor every rule under "Decisions and rules".',
      '3. Start at "Next steps", step 1. Ask the user only about what "Open questions and blockers" lists.',
      '4. Paths are as they were on the original machine; a teammate may need to adapt them.',
      '5. Secret values were taken out of this handoff on purpose. Before a step that needs one listed under "Secrets needed", ask the user whether it is already set; if not, ask them to set it themselves as an environment variable or in a .env file that git ignores. Never ask them to paste a token or password into the chat.',
      '',
    ].join('\n')
    // Outside git the handoff works the same; it only says there is no git state, rather than "no changes".
    const tree = !g.branch
      ? '## Working tree\n- not a git folder (or git is not installed): no git state was recorded. The files the chat touched are in the appendices.'
      : [
      '## Working tree',
      `- branch: ${g.branch}`,
      `- uncommitted changes:\n${indent(g.dirty.split('\n').slice(0, 40).join('\n'))}`,
      ...(g.since ? [`- commits made since this chat began (at ${g.since}):\n${indent(g.commits.split('\n').filter(l => /^[0-9a-f]{7,} /.test(l)).join('\n'))}`] : []),
      `- recent commits:\n${indent(g.log)}`,
    ].join('\n')
    // The last of three layers against leaked secrets: whatever the model or the transcript let through.
    const text = redactSecrets(`${header}\n${body}\n\n${tree}\n\n${renderFacts(facts)}\n`)

    let path = ''

    try {
      const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))

      if (home) {
        path = `${home.replace(/[\\/]$/, '')}/.claude/handoffs/${stamp(now)}-${sessionId.slice(0, 8)}.md`
        await $.fs.write(path, text)
      }
    } catch {
      path = ''
    }

    await update($, draft, () => text)
    await update($, words, () => wordsOf(text))
    await update($, savedPath, () => path)
    await update($, atTurns, () => facts.userTurns)
    await update($, status, () => 'ready')
    $.ui.toast('Handoff ready. Press "Copy", open a new session yourself and paste it there.')
  } catch (e) {
    await update($, error, () => (e instanceof Error ? e.message : String(e)))
    await update($, status, () => 'failed')
  } finally {
    isWorking = false
    $.ui.invalidate('ui.render')
  }
}

// This copy never closes or clears the chat: there is no "Start fresh chat". The person copies the handoff
// and opens a new session themselves, so nothing in this chat can be lost by a click.

const check = async ($: EngineInterface) => {
  if (isWorking || isTurnRunning || (await read($, status)) === 'working') {
    return
  }

  const current = await read($, status)

  if (current === 'ready' || current === 'failed') {
    return
  }

  // Cache Clock's numbers can outlive the chat they came from: never fire in a chat with no turns yet.
  if ((await $.session.turns()) === 0) {
    return
  }

  const cache = await readCache($)

  // A long chat only offers the handoff: writing it is a model call over the whole chat, so it waits for the click.
  if (!isTokenOffered && cache.tokens >= TOKEN_LIMIT) {
    isTokenOffered = true
    await update($, reason, () => 'tokens')
    await update($, isHidden, () => false)
    await update($, status, () => 'offer')

    return
  }

  const now = await $.clock.now()
  const isCold = cache.last > 0 && cache.ttl > 0 && now >= cache.last + cache.ttl

  if (isCold && cache.tokens >= MIN_COLD_TOKENS && coldOfferedFor !== cache.last) {
    // Writing the handoff re-caches the whole chat, so a cold cache only offers it: nothing is spent until the click.
    coldOfferedFor = cache.last
    await update($, reason, () => 'cold')
    await update($, isHidden, () => false)
    await update($, status, () => 'offer')
  }
}

const runCommand = async ($: EngineInterface, args: string): Promise<{ text: string }> => {
  const arg = args.trim().toLowerCase()

  if (arg === 'start') {
    return { text: 'This copy does not start a fresh chat for you. Use /handover copy, open a new session, and paste it there.' }
  }

  if (arg === 'copy' || arg === 'show') {
    const text = await read($, draft)

    if (!text) {
      return { text: 'No handoff written yet. Type /handover first.' }
    }

    if (arg === 'show') {
      return { text }
    }

    const copied = await $.ui.copy({ text })

    return { text: copied.isCopied ? 'Handoff prompt copied.' : `Could not copy (${copied.reason}). Use /handover show.` }
  }

  if (isWorking) {
    return { text: 'The handoff is already being written.' }
  }

  if ((await $.session.turns()) === 0) {
    return { text: 'Nothing to hand off yet: this chat is empty.' }
  }

  void generate($, 'command')

  return { text: 'Writing the handoff prompt. A button to start the fresh chat appears above the prompt when it is ready.' }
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
    const description = 'Write a detailed handoff prompt to paste into a new session. Args: copy, show'

    // The installed handoff:handoff skill may own /handoff: then the same command answers as /handover.
    try {
      await $.command.register({ name: 'handoff', description })
    } catch (error) {
      $.ui.log(`chat-handoff: /handoff is taken (${String(error)}); use /handover`, { to: 'debug' })
    }

    await $.command.register({ name: 'handover', description })

    // A leftover working/failed band from another chat must not greet a new one.
    const left = await read($, status)

    if (left === 'working' || left === 'failed') {
      await update($, status, () => 'idle')
    }

    // A reload runs this again: keep the commit the chat really began at.
    if (!(await read($, startHead))) {
      const head = await git($, ['rev-parse', 'HEAD'])
      await update($, startHead, () => head)
    }

    $.clock.every(TICK_MS, () => {
      void check($)
    })

    return next(e)
  })

  on('command.run', { command: 'handoff' }, ($, e) => runCommand($, e.args))
  on('command.run', { command: 'handover' }, ($, e) => runCommand($, e.args))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnRunning = true

      // The cache is warm again: the cold offer no longer applies. A long-chat offer stays until answered.
      if ((await read($, status)) === 'offer' && (await read($, reason)) === 'cold') {
        await update($, status, () => 'idle')
      }
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnRunning = false
    }

    return next(e)
  })

  // A new chat starts the triggers over.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      isTokenOffered = false
      coldOfferedFor = 0
      isTurnRunning = false
      await update($, status, () => 'idle')
      await update($, draft, () => '')
      await update($, savedPath, () => '')
      const head = await git($, ['rev-parse', 'HEAD'])
      await update($, startHead, () => head)
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    // Switchboard is optional and its state is not in this mod's contract, so the value is typed here by hand.
    const hiddenBy = ((await $.state.get({ plugin: 'switchboard', key: 'hidden' } as never)).value as string[] | undefined) ?? []

    if (hiddenBy.includes($.plugin.name)) {
      return below
    }

    const current = await read($, status)

    if (current === 'idle' || e.props.hasSurvey || (await read($, isHidden))) {
      return below
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const why = WHY[await read($, reason)] ?? ''
    const hide = <Button key="hide" label="×" onPress={() => update($, isHidden, () => true)} />

    if (current === 'offer') {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text color={AMBER} weight="bold">⇄ Handoff</Text>
          <Text dimColor>
            {(await read($, reason)) === 'cold'
              ? `${why}: writing a handoff now costs one full re-cache.`
              : `${why}: writing a handoff uses one model call over the whole chat.`}
          </Text>
          <Button key="write" label="Write handoff" variant="primary" onPress={() => void generate($, 'cold')} />
          {hide}
        </Box>
      ))
    }

    if (current === 'working') {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text color={AMBER} weight="bold">⇄ Handoff</Text>
          <Text dimColor>{`${why}: writing the handoff prompt from the whole chat...`}</Text>
        </Box>
      ))
    }

    if (current === 'failed') {
      return stack(Box, below, (
        <Box paddingX={1} gap={1}>
          <Text color={RED} weight="bold">⇄ Handoff failed</Text>
          <Text dimColor wrap="truncate-end">{await read($, error)}</Text>
          <Button key="retry" label="Retry" onPress={() => void generate($, 'command')} />
          {hide}
        </Box>
      ))
    }

    const path = await read($, savedPath)
    const isStale = (await $.session.turns()) > (await read($, atTurns))

    return stack(Box, below, (
      <Box flexDirection="column" paddingX={1}>
        <Box gap={1}>
          <Text color={GREEN} weight="bold">⇄ Handoff ready</Text>
          <Text dimColor>{`${why} · ${await read($, words)} words · copy it, then paste it into a new session`}</Text>
          <Button
            key="copy"
            label="Copy"
            variant="primary"
            onPress={async press => {
              const copied = await $.ui.copy({ text: await read($, draft), surface: press.surface })
              $.ui.toast(copied.isCopied ? 'Handoff prompt copied.' : `Could not copy (${copied.reason}). Use /handover show.`)
            }}
          />
          {hide}
        </Box>
        <Text dimColor wrap="truncate-end">
          {`${isStale ? 'The chat moved on since: /handover writes a fresh one. ' : ''}${path ? `Saved to ${path} (send this file to a teammate)` : '/handover show prints it as plain text'}`}
        </Text>
      </Box>
    ))
  })
}
