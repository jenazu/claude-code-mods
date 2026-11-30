import { expect, mock, test } from 'claude-code/testing'

import {
  commandOf,
  describe,
  drawnBy,
  hasPanelIn,
  isNewer,
  marketplaceLocations,
  moduleOf,
  parseFullList,
  parseList,
  shorten,
  sourceIn,
  titleOf,
} from '../hooks/scan'

test('a mod is told from other plugins by the module its hooks.json names', async () => {
  expect(moduleOf('{ "modules": ["./register.tsx"] }')).toBe('./register.tsx')
  expect(moduleOf('{ "hooks": {} }')).toBe('')
  expect(moduleOf('not json')).toBe('')
})

test('what a mod is called, what it says and whether it has a panel', async () => {
  expect(titleOf('screen-share')).toBe('Screen Share')
  expect(titleOf('brain_dump')).toBe('Brain Dump')
  expect(describe('{ "description": "Hides things." }')).toBe('Hides things.')
  expect(describe('{}')).toBe('')
  expect(commandOf("await $.command.register({ name: 'replay', description: 'x' })")).toBe('replay')
  expect(commandOf('no command here')).toBe('')
  expect(hasPanelIn("void $.ui.open({ id: PANE, title: 'x' })")).toBe(true)
  expect(hasPanelIn("on('ui.render', { component: 'AbovePrompt' }, h)")).toBe(true)
  expect(hasPanelIn("on('prompt.submit', h)")).toBe(false)
  expect(shorten('a '.repeat(100)).length).toBeLessThanOrEqual(110)
})

test('the list is read from the CLI JSON and bad output gives nothing', async () => {
  expect(parseList('[{"id":"a@skills-dir","enabled":true},{"nope":1}]')).toEqual([{ id: 'a@skills-dir', enabled: true }])
  expect(parseList('oops')).toEqual([])
  expect(parseList('{}')).toEqual([])
})

test('the plugin that drew a result is the innermost link that returned it', async () => {
  const tree = { type: 'Box', text: 'band' }
  const trace = [
    { plugin: 'switchboard', returned: tree },
    { plugin: 'cache-clock', returned: tree },
    { plugin: 'chat-handoff', returned: undefined },
    { plugin: 'engine', returned: undefined },
  ]

  expect(drawnBy(trace, tree)).toBe('cache-clock')
  expect(drawnBy(trace, { other: true })).toBe('')
})

test('versions compare by number, not by text', async () => {
  expect(isNewer('0.3.0', '0.2.1')).toBe(true)
  expect(isNewer('0.10.0', '0.9.0')).toBe(true)
  expect(isNewer('0.2.0', '0.2.0')).toBe(false)
  expect(isNewer('0.1.9', '0.2.0')).toBe(false)
})

test('the full list keeps installed plugins and the available ones whose folder is in the clone', async () => {
  const out = parseFullList(
    JSON.stringify({
      installed: [{ id: 'a@m', version: '0.1.0' }],
      available: [
        { pluginId: 'b@m', name: 'b', marketplaceName: 'm', source: './plugins/b', description: 'B' },
        { pluginId: 'c@x', name: 'c', marketplaceName: 'x', source: { source: 'url', url: 'https://x' } },
      ],
    }),
  )

  expect(out.installed).toEqual([{ id: 'a@m', version: '0.1.0' }])
  expect(out.available).toEqual([{ id: 'b@m', name: 'b', marketplace: 'm', source: './plugins/b', description: 'B' }])
  expect(parseFullList('[{"id":"a@m"}]')).toEqual({ installed: [{ id: 'a@m' }], available: [] })
  expect(parseFullList('oops')).toEqual({ installed: [], available: [] })
  expect(marketplaceLocations('{"m":{"installLocation":"C:\\\\k\\\\m"}}')).toEqual({ m: 'C:/k/m' })
  expect(sourceIn('{"plugins":[{"name":"a","source":"./plugins/a"}]}', 'a')).toBe('./plugins/a')
  expect(sourceIn('{"plugins":[{"name":"a","source":{"source":"url"}}]}', 'a')).toBe('')
})

const INSTALLED = [
  { id: 'cache-clock@mods', version: '0.2.0', scope: 'user', enabled: true, installPath: 'C:\\m\\cache-clock' },
  { id: 'screen-share@mods', version: '0.1.0', scope: 'user', enabled: false, installPath: 'C:\\m\\screen-share' },
  { id: 'some-skill@mods', version: '1.0.0', scope: 'user', enabled: true, installPath: 'C:\\m\\some-skill' },
]

const AVAILABLE = [
  { pluginId: 'reflect@mods', name: 'reflect', marketplaceName: 'mods', source: './plugins/reflect', description: 'Saves rules' },
  { pluginId: 'plain@mods', name: 'plain', marketplaceName: 'mods', source: './plugins/plain', description: 'Not a mod' },
]

const MARKET = 'C:/home/.claude/plugins/marketplaces/mods'

const FILES: Record<string, string> = {
  'C:/m/cache-clock/hooks/hooks.json': '{ "modules": ["./register.tsx"] }',
  'C:/m/cache-clock/hooks/register.tsx': "$.command.register({ name: 'keep', description: 'x' }); on('ui.render', { component: 'AbovePrompt' }, h)",
  'C:/m/cache-clock/.claude-plugin/plugin.json': '{ "description": "Counts down until the cache goes cold" }',
  'C:/m/screen-share/hooks/hooks.json': '{ "modules": ["./register.tsx"] }',
  'C:/m/screen-share/hooks/register.tsx': "$.command.register({ name: 'screen-share', description: 'x' })",
  'C:/m/screen-share/.claude-plugin/plugin.json': '{ "description": "Hides names" }',
  'C:/home/.claude/plugins/known_marketplaces.json': JSON.stringify({ mods: { installLocation: 'C:\\home\\.claude\\plugins\\marketplaces\\mods' } }),
  [`${MARKET}/.claude-plugin/marketplace.json`]: JSON.stringify({
    plugins: ['cache-clock', 'screen-share', 'reflect', 'plain'].map(name => ({ name, source: `./plugins/${name}` })),
  }),
  [`${MARKET}/plugins/cache-clock/.claude-plugin/plugin.json`]: '{ "version": "0.3.0" }',
  [`${MARKET}/plugins/screen-share/.claude-plugin/plugin.json`]: '{ "version": "0.1.0" }',
  [`${MARKET}/plugins/reflect/hooks/hooks.json`]: '{ "modules": ["./register.tsx"] }',
  [`${MARKET}/plugins/reflect/hooks/register.tsx`]: "$.command.register({ name: 'reflect', description: 'x' })",
  [`${MARKET}/plugins/reflect/.claude-plugin/plugin.json`]: '{ "description": "Asks where to save a rule" }',
}

const PANE = {
  plugin: 'switchboard',
  component: 'Pane',
  requestId: 'switchboard',
  surface: 'terminal',
  props: { title: 'Mods', isFocused: true, bodyColumns: 80, placement: 'inline', scroll: { offset: 0, bodyRows: 22 }, view: {} },
} as const

test('/mods lists the mods, offers updates and mods not installed, and each button runs its command', async ($, on) => {
  const ran: string[][] = []

  mock.clock(on)
  on('command.register', () => ({ value: { command: 'mods' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({}))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\home' : undefined }))
  on('fs.exists', (_, e) => ({ value: e.path.replace(/\\/g, '/') in FILES }))
  on('fs.read', (_, e) => ({ value: FILES[e.path.replace(/\\/g, '/')] ?? '' }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout =
      e.argv[2] !== 'list' ? '' : e.argv.includes('--available') ? JSON.stringify({ installed: INSTALLED, available: AVAILABLE }) : JSON.stringify(INSTALLED)

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(JSON.stringify(await $.command.run({ command: 'mods', args: '' }))).toContain('2 mods')

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text', text: /Cache Clock/ }))?.text).toBe('Cache Clock')
  expect((await ui.find({ type: 'Text', text: /Screen Share/ }))?.text).toBe('Screen Share')
  expect(await ui.find({ type: 'Text', text: /Some Skill/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /Counts down/ }))?.text).toBe('Counts down until the cache goes cold')
  expect((await ui.find({ type: 'Text', text: /\/keep/ }))?.text).toBe('/keep')
  expect((await ui.find({ type: 'Text', text: /1 of 2 on/ }))?.text).toBe('1 of 2 on')

  // A newer version in the clone gets an Update button; the same version does not.
  expect((await ui.find({ type: 'Text', text: /1 to update/ }))?.text).toBe('1 to update')
  await ui.press({ key: 'up-cache-clock@mods' })
  expect(ran.some(argv => argv.join(' ') === 'claude plugin update cache-clock@mods --scope user')).toBe(true)
  expect((await ui.find({ type: 'Text', text: /updated to 0.3.0/ }))?.text).toBe(
    'Cache Clock is updated to 0.3.0. Restart Claude Code to use the new version.',
  )

  // A mod not installed is offered; a plain plugin is not.
  expect((await ui.find({ type: 'Text', text: /Not installed/ }))?.text).toBe('Not installed (1)')
  expect((await ui.find({ type: 'Text', text: /Asks where to save/ }))?.text).toBe('Asks where to save a rule')
  expect(await ui.find({ type: 'Text', text: /Not a mod/ })).toBeUndefined()
  await ui.press({ key: 'get-reflect@mods' })
  expect(ran.some(argv => argv.join(' ') === 'claude plugin install reflect@mods --scope user')).toBe(true)

  await ui.press({ key: 'on-cache-clock@mods' })
  expect(ran.some(argv => argv.join(' ') === 'claude plugin disable cache-clock@mods --scope user')).toBe(true)
  expect((await ui.find({ type: 'Text', text: /is off in every chat/ }))?.text).toBe(
    'Cache Clock is off in every chat. This chat may keep showing what it already drew until you start a new chat.',
  )

  await ui.press({ key: 'on-screen-share@mods' })
  expect(ran.some(argv => argv.join(' ') === 'claude plugin enable screen-share@mods --scope user')).toBe(true)

  await ui.press({ key: 'check' })
  expect(ran.some(argv => argv.join(' ') === 'claude plugin marketplace update')).toBe(true)
  await ui.unmount()
})
