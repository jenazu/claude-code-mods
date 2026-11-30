// Telling a dictated prompt from a typed one. Claude Code does not say how a prompt was entered,
// so this reads the text itself: speech-to-text gives long, unbroken runs of words with little
// punctuation, filler words and stutters, and none of the code, paths or line breaks people type.

// Below this many words a prompt is never treated as dictated: short voice prompts are clear enough.
export const MIN_VOICE_WORDS = 40

// Fillers that speech-to-text writes down and people rarely type. Matched as whole words or phrases.
const FILLERS = [
  // Vietnamese
  'ừm', 'ừ m', 'ờm', 'ờ', 'ơ', 'ừ', 'kiểu như', 'kiểu là', 'thì là', 'nói chung là', 'đại loại', 'cái gì nhỉ', 'gì nhỉ',
  'đúng không nhỉ', 'à mà', 'ý là', 'ý tôi là', 'ý mình là',
  // English
  'um', 'uh', 'uhm', 'erm', 'hmm', 'you know', 'i mean', 'kind of like', 'sort of like', 'basically like',
]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const FILLER_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${FILLERS.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu')

// Typed-only signs: code, paths, markup, lists. Dictation does not produce these.
const TYPED_RE = /[`{}<>=;\\|_#*]|\/\w|\w\.\w{2,4}\b|^\s*[-*\d]+[.)]?\s/m

export type VoiceSigns = { words: number; fillers: number; stutters: number; sentences: number; isTyped: boolean }

export const voiceSigns = (text: string): VoiceSigns => {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const lower = words.map(w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
  let stutters = 0

  for (let i = 1; i < lower.length; i++) {
    if (lower[i] && lower[i] === lower[i - 1]) {
      stutters++
    }
  }

  return {
    words: words.length,
    fillers: (text.match(FILLER_RE) ?? []).length,
    stutters,
    sentences: (text.match(/[.!?…]+(\s|$)/g) ?? []).length,
    isTyped: /\n/.test(text.trim()) || TYPED_RE.test(text),
  }
}

// True when the prompt reads like speech-to-text output.
export const looksDictated = (text: string): boolean => {
  const s = voiceSigns(text)

  if (s.words < MIN_VOICE_WORDS || s.isTyped) {
    return false
  }

  // Words per sentence: speech-to-text often runs on for a long time with no full stop.
  const runOn = s.words / Math.max(1, s.sentences) >= 35
  const score = (s.fillers >= 2 ? 2 : s.fillers) + (s.stutters >= 1 ? 1 : 0) + (runOn ? 1 : 0)

  return score >= 2
}
