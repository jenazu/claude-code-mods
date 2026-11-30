import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mod, Offer } from '../types'
import {
  commandOf,
  describe,
  drawnBy,
  hasPanelIn,
  isNewer,
  marketplaceLocations,
  marketplaceOf,
  moduleOf,
  nameOf,
  parseFullList,
  shorten,
  sourceIn,
  titleOf,
  versionOf,
} from './scan'
import type { AvailablePlugin, ListedPlugin } from './scan'

const PANE = 'switchboard'
// While the pane is open the list is read again this often, so a mod you just added or removed shows up.
const REFRESH_MS = 5000
const GREEN = 'success'
// The busy id of the "Check for updates" button.
const CHECK = 'check-for-updates'
const ACCENT = 'suggestion'

// Change the tag when a row's fields change: it declines what an earlier version stored, which outlives a reload.
const mods = atom({ plugin: 'switchboard', key: 'mods' } as const, [] as Mod[], { shape: 'mods-2' })
// Mods a marketplace offers that are not installed.
const offers = atom({ plugin: 'switchboard', key: 'offers' } as const, [] as Offer[], { shape: 'offers-1' })
// Names of the mods whose panel is hidden: they stay on, their pane or band is not drawn.
const hidden = atom({ plugin: 'switchboard', key: 'hidden' } as const, [] as string[])
const note = atom({ plugin: 'switchboard', key: 'note' } as const, '')
// The id of the mod a CLI command is running for: only its button shows "...".
const busyId = atom({ plugin: 'switchboard', key: 'busyId' } as const, '')

// What reading a mod's files found, kept by folder and version so the list is cheap to refresh.
const known = new Map<string, Omit<Mod, 'id' | 'isEnabled' | 'scope' | 'version' | 'latest'> | null>()
let seenAt = 0
// The version each installed mod has in its marketplace's clone, from the last full refresh.
let latestById: Record<string, string> = {}

const slash = (path: string) => path.replace(/\\/g, '/')

const readText = async ($: EngineInterface, path: string): Promise<string> => {
  try {
    return (await $.fs.exists(path)) ? await $.fs.read(path) : ''
  } catch {
    return ''
  }
}

// What a plugin folder holds, or null when it is not a mod. Anything else (skills, agents) is left out.
const readFolder = async ($: EngineInterface, folder: string, id: string, version: string) => {
  const key = `${folder}@${version}`

  if (!known.has(key)) {
    const base = slash(folder)
    const module = moduleOf(await readText($, `${base}/hooks/hooks.json`))
    let found: Omit<Mod, 'id' | 'isEnabled' | 'scope' | 'version' | 'latest'> | null = null

    if (module) {
      const source = await readText($, `${base}/hooks/${module.replace(/^\.\//, '')}`)
      const name = nameOf(id)

      found = {
        name,
        title: titleOf(name),
        description: shorten(describe(await readText($, `${base}/.claude-plugin/plugin.json`))),
        command: commandOf(source),
        hasPanel: hasPanelIn(source),
      }
    }

    known.set(key, found)
  }

  return known.get(key) ?? null
}

const inspect = async ($: EngineInterface, plugin: ListedPlugin): Promise<Mod | null> => {
  if (!plugin.installPath) {
    return null
  }

  const version = plugin.version ?? ''
  const found = await readFolder($, plugin.installPath, plugin.id, version)
  const latest = latestById[plugin.id] ?? ''

  return found
    ? {
        ...found,
        id: plugin.id,
        isEnabled: plugin.enabled !== false,
        scope: plugin.scope ?? 'user',
        version,
        latest: latest && version && isNewer(latest, version) ? latest : '',
      }
    : null
}

// Where Claude Code keeps its plugins: `CLAUDE_CONFIG_DIR`, else `~/.claude`.
const pluginsDir = async ($: EngineInterface): Promise<string> => {
  const config = await $.env.get('CLAUDE_CONFIG_DIR')

  if (config) {
    return `${slash(config)}/plugins`
  }

  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || ''

  return home ? `${slash(home)}/.claude/plugins` : ''
}

// Reads each marketplace's clone: the version it has of every installed mod, and the mods it offers.
const readMarketplaces = async ($: EngineInterface, installed: ListedPlugin[], available: AvailablePlugin[]) => {
  const dir = await pluginsDir($)
  const where = dir ? marketplaceLocations(await readText($, `${dir}/known_marketplaces.json`)) : {}
  const catalogs = new Map<string, string>()
  const catalog = async (market: string) => {
    if (!catalogs.has(market)) {
      catalogs.set(market, await readText($, `${where[market]}/.claude-plugin/marketplace.json`))
    }

    return catalogs.get(market) ?? ''
  }
  const latest: Record<string, string> = {}

  for (const plugin of installed) {
    const market = marketplaceOf(plugin.id)
    const source = where[market] ? sourceIn(await catalog(market), nameOf(plugin.id)) : ''
    const version = source ? versionOf(await readText($, `${where[market]}/${source.slice(2)}/.claude-plugin/plugin.json`)) : ''

    if (version) {
      latest[plugin.id] = version
    }
  }

  const offered: Offer[] = []

  for (const plugin of available) {
    const root = where[plugin.marketplace]
    const found = root ? await readFolder($, `${root}/${plugin.source.slice(2)}`, plugin.id, 'offer') : null

    if (found) {
      offered.push({
        id: plugin.id,
        title: found.title,
        description: found.description || shorten(plugin.description),
        command: found.command,
      })
    }
  }

  return { latest, offered: offered.sort((x, y) => x.title.localeCompare(y.title)) }
}

// `full` also reads the marketplaces, for newer versions and mods not installed yet. The timer's
// quick refresh keeps what the last full one found.
const refresh = async ($: EngineInterface, full = false) => {
  try {
    const argv = full ? ['claude', 'plugin', 'list', '--json', '--available'] : ['claude', 'plugin', 'list', '--json']
    const run = await $.process.run(argv, { timeoutMs: 30_000 })

    if (run.exitCode !== 0) {
      await update($, note, () => `Could not read the list of mods (${firstLine(run.stderr)}).`)

      return
    }

    const { installed, available } = parseFullList(run.stdout)

    if (full) {
      const found = await readMarketplaces($, installed, available)

      latestById = found.latest
      await update($, offers, () => found.offered)
    }

    const listed: Mod[] = []

    for (const plugin of installed) {
      const mod = await inspect($, plugin)

      if (mod) {
        listed.push(mod)
      }
    }

    listed.sort((x, y) => x.title.localeCompare(y.title))
    await update($, mods, () => listed)
  } catch (e) {
    await update($, note, () => `Could not read the list of mods (${e instanceof Error ? e.message : String(e)}).`)
  }
}

const firstLine = (text: string) => text.trim().split('\n')[0] || 'unknown error'

// Runs one `claude plugin ...` command for a row; only that row's button shows "...".
const runFor = async ($: EngineInterface, id: string, argv: string[], done: string, failed: string, timeoutMs = 60_000) => {
  if (await read($, busyId)) {
    return
  }

  await update($, busyId, () => id)

  try {
    const run = await $.process.run(argv, { timeoutMs })

    await update($, note, () => (run.exitCode === 0 ? done : `${failed}: ${firstLine(run.stderr || run.stdout)}`))
  } catch (e) {
    await update($, note, () => `${failed}: ${e instanceof Error ? e.message : String(e)}`)
  }

  await refresh($, true)
  await update($, busyId, () => '')
}

const toggle = async ($: EngineInterface, mod: Mod) => {
  if (mod.name === $.plugin.name) {
    return
  }

  await runFor(
    $,
    mod.id,
    ['claude', 'plugin', mod.isEnabled ? 'disable' : 'enable', mod.id, '--scope', mod.scope],
    mod.isEnabled
      ? `${mod.title} is off in every chat. This chat may keep showing what it already drew until you start a new chat.`
      : `${mod.title} is on in every chat. A chat that is already open may need a restart before its command works.`,
    `Could not switch ${mod.title} ${mod.isEnabled ? 'off' : 'on'}`,
  )
}

const upgrade = ($: EngineInterface, mod: Mod) =>
  runFor(
    $,
    mod.id,
    ['claude', 'plugin', 'update', mod.id, '--scope', mod.scope],
    `${mod.title} is updated to ${mod.latest}. Restart Claude Code to use the new version.`,
    `Could not update ${mod.title}`,
    120_000,
  )

const install = ($: EngineInterface, offer: Offer) =>
  runFor(
    $,
    offer.id,
    ['claude', 'plugin', 'install', offer.id, '--scope', 'user'],
    `${offer.title} is installed for every project. Start a new chat to use it.`,
    `Could not install ${offer.title}`,
    120_000,
  )

// Pulls every marketplace again, so a version pushed since the last pull shows up.
const checkUpdates = async ($: EngineInterface) => {
  await runFor($, CHECK, ['claude', 'plugin', 'marketplace', 'update'], 'Marketplaces checked: no newer versions.', 'Could not check the marketplaces', 120_000)

  const newer = (await read($, mods)).filter(m => m.latest)

  if (newer.length) {
    await update($, note, () => `Newer versions: ${newer.map(m => `${m.title} ${m.latest}`).join(', ')}.`)
  }
}

const toggleHidden = async ($: EngineInterface, mod: Mod) => {
  const isHidden = (await read($, hidden)).includes(mod.name)

  await update($, hidden, list => (isHidden ? list.filter(n => n !== mod.name) : [...list, mod.name]))
  await update($, note, () => (isHidden ? `${mod.title}'s panel is showing again.` : `${mod.title} stays on, its panel is hidden.`))
  $.ui.invalidate('ui.render')
}

const openBoard = async ($: EngineInterface) => {
  await update($, note, () => '')
  await $.ui.open({ id: PANE, title: 'Mods', focus: true, closeOnEscape: true, rows: 22 })
  seenAt = await $.clock.now()
  await refresh($, true)

  return { text: `${(await read($, mods)).length} mods. Switch each one on or off, or hide its panel, in the Mods pane.` }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const description = 'One list of every mod you run: switch each on or off, hide its panel'

    // A built-in /mods may own the name: then /switchboard opens the same list.
    try {
      await $.command.register({ name: 'mods', description })
    } catch (error) {
      $.ui.log(`switchboard: /mods is taken (${String(error)}); use /switchboard`, { to: 'debug' })
    }

    await $.command.register({ name: 'switchboard', description })

    $.clock.every(REFRESH_MS, async () => {
      // Only while the pane is on screen: it draws, and each draw says so.
      if ((await $.clock.now()) - seenAt < REFRESH_MS * 2) {
        await refresh($)
      }
    })

    return next(e)
  })

  on('command.run', { command: 'mods' }, $ => openBoard($))
  on('command.run', { command: 'switchboard' }, $ => openBoard($))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, mods)
    const off = await read($, hidden)
    const busy = await read($, busyId)
    const offered = await read($, offers)
    const message = await read($, note)

    seenAt = await $.clock.now()

    return (
      <Box flexDirection="column" paddingX={1}>
        <Box gap={2}>
          <Text color={ACCENT} weight="bold">Mods</Text>
          <Text dimColor>{`${list.filter(m => m.isEnabled).length} of ${list.length} on`}</Text>
          {list.some(m => m.latest) && <Text color="warning">{`${list.filter(m => m.latest).length} to update`}</Text>}
        </Box>
        <Box gap={2}>
          <Button key="refresh" label="Refresh" onPress={() => refresh($, true)} />
          <Button key="check" label={busy === CHECK ? '...' : 'Check for updates'} onPress={() => checkUpdates($)} />
          <Button key="close" label="Close" hotkey="c" onPress={() => $.ui.close({ id: PANE })} />
        </Box>
        {list.length === 0 && <Text dimColor>Reading the mods...</Text>}
        {list.map(mod => {
          const isSelf = mod.name === $.plugin.name
          const isHidden = off.includes(mod.name)

          return (
            <Box key={`row-${mod.id}`} flexDirection="column" marginTop={1}>
              <Box gap={1}>
                {isSelf ? (
                  <Text dimColor>always on</Text>
                ) : (
                  <Button
                    key={`on-${mod.id}`}
                    label={busy === mod.id ? '...' : mod.isEnabled ? '● On' : '○ Off'}
                    variant={mod.isEnabled ? 'primary' : undefined}
                    onPress={() => toggle($, mod)}
                  />
                )}
                {mod.hasPanel && mod.isEnabled && (
                  <Button key={`eye-${mod.id}`} label={isHidden ? 'Show panel' : 'Hide panel'} onPress={() => toggleHidden($, mod)} />
                )}
                {mod.latest !== '' && (
                  <Button key={`up-${mod.id}`} label={`Update to ${mod.latest}`} onPress={() => upgrade($, mod)} />
                )}
                <Text weight="bold" dimColor={!mod.isEnabled}>{mod.title}</Text>
                {mod.version !== '' && <Text dimColor>{mod.version}</Text>}
                {isHidden && mod.isEnabled && <Text color="warning">hidden</Text>}
              </Box>
              {mod.description !== '' && <Text dimColor wrap="truncate-end">{mod.description}</Text>}
              {mod.command !== '' && <Text dimColor italic>{`/${mod.command}`}</Text>}
            </Box>
          )
        })}
        {offered.length > 0 && (
          <Box marginTop={1}>
            <Text color={ACCENT} weight="bold">{`Not installed (${offered.length})`}</Text>
          </Box>
        )}
        {offered.map(offer => (
          <Box key={`offer-${offer.id}`} flexDirection="column" marginTop={1}>
            <Box gap={1}>
              <Button key={`get-${offer.id}`} label={busy === offer.id ? '...' : 'Install'} onPress={() => install($, offer)} />
              <Text weight="bold" dimColor>{offer.title}</Text>
            </Box>
            {offer.description !== '' && <Text dimColor wrap="truncate-end">{offer.description}</Text>}
            {offer.command !== '' && <Text dimColor italic>{`/${offer.command}`}</Text>}
          </Box>
        ))}
        <Box marginTop={1} flexDirection="column">
          {message !== '' && <Text color={GREEN}>{message}</Text>}
          <Text dimColor>Off means off in every chat. Hide keeps a mod on but its panel out of sight. New mods appear here by themselves.</Text>
        </Box>
      </Box>
    )
  })

  // Hide, for panes: a hidden mod's pane is replaced by one line. Bands above the prompt hide themselves: each reads this list.

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    const out = await next(e)
    const off = await read($, hidden)

    if (e.requestId === PANE || off.length === 0 || !off.includes(drawnBy(next.trace, out))) {
      return out
    }

    const { Text } = $.ui.resolve(e)

    return <Text dimColor>Hidden. Open /mods to show this panel again.</Text>
  })
}
