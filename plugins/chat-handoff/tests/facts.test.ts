import { expect, test } from 'claude-code/testing'

import { addDiskChanges, extractFacts, renderFacts } from '../hooks/facts'

const use = (tool: string, input: Record<string, unknown>) => ({ tool_use_id: `${tool}-1`, tool, input })

test('facts: files, skills, commands, links and tools are read from the transcript', async () => {
  const facts = extractFacts([
    { role: 'user', text: '<command-name>/helper-desk</command-name> see https://example.com/a.', toolUses: [] },
    {
      role: 'assistant',
      text: 'Reading.',
      toolUses: [
        use('Read', { file_path: 'a.md' }),
        use('Edit', { file_path: 'a.md' }),
        use('Write', { file_path: 'b.md' }),
        use('Skill', { skill: 'plugin-authoring' }),
        use('WebFetch', { url: 'https://example.com/b' }),
        use('Bash', { command: 'git status\nls' }),
        use('mcp__x__y', {}),
      ],
    },
  ])

  expect(facts.files.map(f => f.path)).toEqual(['b.md', 'a.md'])
  expect(facts.files.find(f => f.path === 'a.md')).toEqual({ path: 'a.md', reads: 1, edits: 1, writes: 0 })
  expect(facts.skills).toEqual(['plugin-authoring'])
  expect(facts.commands).toEqual(['/helper-desk'])
  expect(facts.links).toEqual(['https://example.com/a', 'https://example.com/b'])
  expect(facts.bash).toEqual(['git status'])
  expect(facts.userTurns).toBe(1)

  const text = renderFacts(facts)

  expect(text).toContain('`b.md` (created or overwritten 1x)')
  expect(text).toContain('MCP: mcp__x__y x1')
})

// A Windows path as the tools report it.
const win = (p: string) => p.split('/').join(String.fromCharCode(92))

test('facts: files git saw change through a shell command move to the changed list', async () => {
  const facts = extractFacts([
    {
      role: 'assistant',
      text: 'Editing.',
      toolUses: [
        use('Read', { file_path: win('E:/repo/plugins/a.tsx') }),
        use('Edit', { file_path: win('E:/repo/plugins/b.md') }),
        use('Read', { file_path: win('E:/repo/c.md') }),
      ],
    },
  ])
  const merged = addDiskChanges(facts, 'E:/repo', ['plugins/a.tsx', 'plugins/b.md', 'guide.md'])

  expect(merged.files.find(f => f.path === 'E:/repo/guide.md')?.onDisk).toBe(true)
  expect(merged.files.find(f => f.path === win('E:/repo/plugins/a.tsx'))?.onDisk).toBe(true)
  expect(merged.files.find(f => f.path === win('E:/repo/plugins/b.md'))?.onDisk).toBeUndefined()
  // The original facts are left as they were.
  expect(facts.files.some(f => f.onDisk)).toBe(false)

  const text = renderFacts(merged)
  const [changed, rest] = text.split('## Appendix B')

  expect(changed).toContain('`E:/repo/guide.md` (changed on disk by a shell command (seen by git))')
  expect(changed).toContain(`\`${win('E:/repo/plugins/a.tsx')}\` (changed on disk by a shell command (seen by git), read 1x)`)
  expect(rest).toContain(`\`${win('E:/repo/c.md')}\` (read 1x)`)
  expect(rest).not.toContain('a.tsx')
})
