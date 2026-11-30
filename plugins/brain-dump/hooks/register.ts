import type { EngineInterface, Register } from 'claude-code'

import { looksDictated } from './voice'

// Typed prompts: brain-dump runs only when you ask, with `/brain-dump <prompt>` or this prefix.
export const TRIGGER = '??'
// Dictated prompts (they read like speech-to-text) are refined by themselves; this prefix sends one as it is.
export const BYPASS = '!!'
// Set to false to stop refining dictated prompts by themselves.
const AUTO_FOR_VOICE = true
// Routing: judging gaps and restructuring is synthesis, not classification, so the Sonnet tier, not Haiku.
const MODEL = 'sonnet'

// The text after the `??` prefix, or undefined when the prompt does not ask for brain-dump.
export const triggered = (text: string): string | undefined =>
  text.trimStart().startsWith(TRIGGER) ? text.trimStart().slice(TRIGGER.length).trim() : undefined

// What to do with a prompt typed at the composer.
export type Route = { kind: 'refine'; text: string; isVoice: boolean } | { kind: 'send'; text: string }

export const routeOf = (text: string, autoForVoice = AUTO_FOR_VOICE): Route => {
  const asked = triggered(text)

  if (asked !== undefined) {
    return { kind: 'refine', text: asked, isVoice: false }
  }

  if (text.trimStart().startsWith(BYPASS)) {
    return { kind: 'send', text: text.trimStart().slice(BYPASS.length).trimStart() }
  }

  return autoForVoice && looksDictated(text) ? { kind: 'refine', text, isVoice: true } : { kind: 'send', text }
}

// One refinement at a time: a second request while one runs is turned away.
let isWorking = false

type Question = { question: string; options: string[] }


const parseQuestions = (raw: string): Question[] => {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')

  if (start === -1 || end <= start) {
    return []
  }

  try {
    const parsed: unknown = JSON.parse(raw.slice(start, end + 1))

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed
      .filter(
        (q): q is Question =>
          typeof q?.question === 'string' &&
          Array.isArray(q.options) &&
          q.options.length >= 2 &&
          q.options.every((o: unknown) => typeof o === 'string'),
      )
      .slice(0, 3)
      .map(q => ({ question: q.question, options: q.options.slice(0, 4) }))
  } catch {
    return []
  }
}

const QUESTIONS_SYSTEM = `You read a long, messy brain-dump prompt (often a voice transcription, so it may contain transcription errors, jumps and contradictions) that someone is about to send to a coding assistant.
Find the 2 or 3 gaps that matter most for doing the job well: an unclear goal, a contradiction, a missing constraint, an undefined "done".
Ask only what the text does not already answer. Never ask something the text states.
Write each question in the same language as the brain dump, ending in a question mark, with 2 to 4 short answer options.
Reply with a JSON array only, no prose: [{"question": "...?", "options": ["...", "..."]}]. Reply [] if nothing important is missing.`

const REWRITE_SYSTEM = `You turn a messy brain-dump prompt into one clear prompt for a coding assistant.
Write it in the same language as the brain dump, as plain text with exactly these four headings in capitals:

THE JOB
THE WHY
THE GUARDRAILS
DONE MEANS

Rules:
- THE JOB: what to do, as short bullets or sentences. Fix obvious voice-transcription errors using context.
- THE WHY: the purpose or motivation behind the job, in one or two sentences.
- THE GUARDRAILS: constraints, limits, things not to do.
- DONE MEANS: concrete, checkable completion criteria.
- Use the answers to the clarifying questions to resolve gaps and contradictions. An answer wins over the original text.
- Keep every concrete detail: names, numbers, paths, tools, deadlines. Do not invent facts. If a section has nothing in the source, write one line saying it was not specified.
- Reply with the prompt only, no preamble, no code fences.`

const refine = async ($: EngineInterface, original: string) => {
  isWorking = true

  const restore = async (message: string) => {
    const box = await $.prompt.fill({ text: original })

    if (!box.isFilled) {
      $.ui.log(`brain-dump: could not refill the prompt box. Your original prompt:\n\n${original}`)
    }

    $.ui.toast(message)
  }

  $.ui.status('brain-dump: reading your prompt...')

  try {
    const asked = await $.model.complete({
      model: MODEL,
      system: QUESTIONS_SYSTEM,
      prompt: original,
      effort: 'low',
      maxTokens: 800,
      timeoutMs: 60000,
    })

    if (!asked.isAnswered) {
      return await restore(`brain-dump: no reply (${asked.reason}). Your original prompt is back in the box.`)
    }

    const answers: { question: string; answer: string }[] = []

    for (const q of parseQuestions(asked.text)) {
      try {
        const answer = await $.ui.ask(q.question, { options: q.options, header: 'Brain-dump' })
        answers.push({ question: q.question, answer })
      } catch {
        return await restore('brain-dump cancelled. Your original prompt is back in the box.')
      }
    }

    $.ui.status('brain-dump: writing the clear prompt...')

    const qa = answers.length
      ? answers.map(a => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n')
      : '(no clarifying questions were needed)'

    const rewritten = await $.model.complete({
      model: MODEL,
      system: REWRITE_SYSTEM,
      prompt: `BRAIN DUMP:\n${original}\n\nCLARIFYING ANSWERS:\n${qa}`,
      effort: 'medium',
      maxTokens: 3000,
      timeoutMs: 90000,
    })

    if (!rewritten.isAnswered) {
      return await restore(`brain-dump: rewrite failed (${rewritten.reason}). Your original prompt is back in the box.`)
    }

    const box = await $.prompt.fill({ text: rewritten.text.trim() })

    if (!box.isFilled) {
      $.ui.log(`brain-dump: could not fill the prompt box. The clear prompt:\n\n${rewritten.text.trim()}`)
    }

    $.ui.toast('Prompt ready. Review it, then press Enter.')
  } catch (error) {
    await restore(`brain-dump failed: ${String(error)}. Your original prompt is back in the box.`)
  } finally {
    isWorking = false
    $.ui.status(undefined)
  }
}

const HELP = `Type /brain-dump followed by your prompt, or start a prompt with ${TRIGGER}. A prompt that reads like dictation is refined by itself; start it with ${BYPASS} to send it as it is. Brain-dump asks 2-3 questions, then puts a clear prompt in the box for you to review and send.`

// Starts a refinement, or says why it cannot.
const start = ($: EngineInterface, text: string): string => {
  if (!text) {
    return HELP
  }

  if (isWorking) {
    return 'brain-dump is already working on a prompt. Finish that one first.'
  }

  void refine($, text)

  return 'brain-dump: answer the questions, then review and send the clear prompt.'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'brain-dump',
      description: 'Turn a long, messy prompt into a clear four-part prompt (asks 2-3 questions first)',
      argumentHint: '<your prompt>',
    })

    return next(e)
  })

  on('command.run', { command: 'brain-dump' }, ($, e) => ({ text: start($, e.args.trim()) }))

  on('prompt.submit', ($, e, next) => {
    const isUsersOwn = e.origin.kind === 'composer'
    const isPlain = !e.command && !e.isMeta && !e.attachments?.length
    if (!isUsersOwn || !isPlain) {
      return next(e)
    }

    const route = routeOf(e.text)

    if (route.kind === 'send') {
      return route.text === e.text ? next(e) : next({ ...e, text: route.text })
    }

    // A dictated prompt that arrives while another is being refined goes through untouched.
    if (route.isVoice && isWorking) {
      return next(e)
    }

    const said = start($, route.text)

    return { drop: route.isVoice ? `brain-dump: this reads like dictation (start with ${BYPASS} to skip). ${said}` : said }
  })
}
