# Brain-Dump

A Claude Code mod that turns a long, messy prompt into a clear one before it is sent: by itself for dictated prompts, only when you ask for typed ones.

![brain-dump](../../assets/brain-dump.png)

*Brain-Dump holds a long, rambling prompt back and asks one short question about a gap. Here the questions came out in Portuguese.*

Dictate a prompt (speech-to-text), or type `/brain-dump` followed by your prompt, or start a typed prompt with `??`. The mod holds it back, asks 2 to 3 short questions about the gaps, then fills the prompt box with a four-part prompt: the job, why, guardrails, and what done means. You read it, edit it and press Enter yourself.

## Behaviour

- **Dictated prompts: by itself.** A prompt that reads like speech-to-text is held back and refined without being asked. Start it with `!!` to send it exactly as dictated.
- **Typed prompts: on request only.** Nothing happens to them, however long. Use `/brain-dump <prompt>` or start the prompt with `??`. `??` in the middle of a prompt does nothing.
- **How dictation is told apart.** Claude Code does not say whether a prompt was typed or dictated, so the mod reads the text (`hooks/voice.ts`): at least 40 words on one line, no code, paths, markup or lists, and at least two of: filler words (`ừm`, `ờ`, `kiểu như`, `um`, `uh`, `you know`...), a repeated word (`the the`), 35 or more words with no full stop. It is a guess: a messy typed prompt can be taken for dictation (use `!!`), and a clean dictated one can pass as typed (use `??`).
- **Help.** `/brain-dump` or `??` with no text says how to use it.
- **One at a time.** A second request while one is being refined is turned away; a dictated prompt that arrives then is sent as it is.
- **Cost.** One small model call to read the gaps and one to write the result, on the `sonnet` tier, only for dictated prompts and when you ask.

## Tuning

`TRIGGER`, `BYPASS`, `AUTO_FOR_VOICE` (set it to `false` to stop refining dictated prompts by themselves) and `MODEL` are constants at the top of `hooks/register.ts`. `MIN_VOICE_WORDS` and the filler list are in `hooks/voice.ts`.

## Install

```
/plugin install brain-dump --marketplace jenazu/claude-code-mods
```

Or copy `plugins/brain-dump` to `~/.claude/skills/brain-dump` (see the [repo README](../../README.md)).
