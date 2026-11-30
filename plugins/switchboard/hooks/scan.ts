// Reading what a mod is, from its own files. Pure parsing: nothing here runs a mod or changes one.

export type ListedPlugin = {
  id: string
  version?: string
  scope?: string
  enabled?: boolean
  installPath?: string
}

export type ModInfo = {
  // `name@source`, as `claude plugin enable` and `disable` take it.
  id: string
  name: string
  title: string
  description: string
  // The first slash command the mod registers, without the slash; empty when it has none.
  command: string
  // Whether it puts a pane or a band on the screen, which is what Hide can act on.
  hasPanel: boolean
  isEnabled: boolean
  scope: string
}

export const parseList = (stdout: string): ListedPlugin[] => {
  try {
    const parsed: unknown = JSON.parse(stdout)

    return Array.isArray(parsed) ? parsed.filter((p): p is ListedPlugin => typeof p?.id === 'string') : []
  } catch {
    return []
  }
}

export const nameOf = (id: string) => id.split('@')[0] ?? id

// `brain-dump` -> `Brain Dump`
export const titleOf = (name: string) =>
  name
    .split(/[-_]+/)
    .filter(Boolean)
    .map(w => w[0]!.toUpperCase() + w.slice(1))
    .join(' ')

// The first module a hooks.json names, or '' when the plugin is not a mod.
export const moduleOf = (hooksJson: string): string => {
  try {
    const modules: unknown = (JSON.parse(hooksJson) as { modules?: unknown }).modules

    return Array.isArray(modules) && typeof modules[0] === 'string' ? modules[0] : ''
  } catch {
    return ''
  }
}

export const commandOf = (source: string): string => /\$\.command\.register\(\s*\{\s*name:\s*['"]([^'"]+)['"]/.exec(source)?.[1] ?? ''

export const hasPanelIn = (source: string): boolean => /\$\.ui\.open\(|component:\s*['"](?:Pane|AbovePrompt)['"]/.test(source)

export const describe = (manifest: string): string => {
  try {
    const text = (JSON.parse(manifest) as { description?: unknown }).description

    return typeof text === 'string' ? text : ''
  } catch {
    return ''
  }
}

// One line is enough on a switchboard row.
export const shorten = (text: string, max = 110) => {
  const flat = text.replace(/\s+/g, ' ').trim()

  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

// Which plugin drew a result: the innermost link of a `next.trace` that returned that very result.
// Links above it only passed it on, so they return the same thing.
export const drawnBy = (trace: readonly { plugin: string; returned?: unknown }[], result: unknown): string => {
  const wanted = JSON.stringify(result)

  for (let i = trace.length - 1; i >= 0; i--) {
    const entry = trace[i]!

    if (entry.returned !== undefined && JSON.stringify(entry.returned) === wanted) {
      return entry.plugin
    }
  }

  return ''
}

// A plugin a marketplace offers that is not installed, as `claude plugin list --json --available` gives it.
export type AvailablePlugin = { id: string; name: string; marketplace: string; source: string; description: string }

// `claude plugin list --json` gives an array; with `--available` it gives `{ installed, available }`.
// Only plugins whose source is a folder inside the marketplace's own clone are kept as available:
// those are the ones whose files can be read here to tell a mod from a plain plugin.
export const parseFullList = (stdout: string): { installed: ListedPlugin[]; available: AvailablePlugin[] } => {
  try {
    const parsed = JSON.parse(stdout) as unknown
    const keep = (list: unknown): ListedPlugin[] =>
      Array.isArray(list) ? list.filter((p): p is ListedPlugin => typeof p?.id === 'string') : []

    if (Array.isArray(parsed)) {
      return { installed: keep(parsed), available: [] }
    }

    const { installed, available } = (parsed ?? {}) as { installed?: unknown; available?: unknown }
    const offered = Array.isArray(available) ? available : []

    return {
      installed: keep(installed),
      available: offered
        .filter(
          (p): p is { pluginId: string; name: string; marketplaceName: string; source: string; description?: unknown } =>
            typeof p?.pluginId === 'string' &&
            typeof p.name === 'string' &&
            typeof p.marketplaceName === 'string' &&
            typeof p.source === 'string' &&
            p.source.startsWith('./'),
        )
        .map(p => ({
          id: p.pluginId,
          name: p.name,
          marketplace: p.marketplaceName,
          source: p.source,
          description: typeof p.description === 'string' ? p.description : '',
        })),
    }
  } catch {
    return { installed: [], available: [] }
  }
}

// `name@marketplace` -> `marketplace`
export const marketplaceOf = (id: string) => (id.includes('@') ? id.slice(id.lastIndexOf('@') + 1) : '')

// True when `latest` is a higher dotted version than `current` (`0.3.0` over `0.2.1`).
export const isNewer = (latest: string, current: string): boolean => {
  const a = latest.split(/[.+-]/).map(n => parseInt(n, 10) || 0)
  const b = current.split(/[.+-]/).map(n => parseInt(n, 10) || 0)

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)

    if (d !== 0) {
      return d > 0
    }
  }

  return false
}

// Where each marketplace is cloned, from `known_marketplaces.json`.
export const marketplaceLocations = (json: string): Record<string, string> => {
  try {
    const parsed = JSON.parse(json) as Record<string, { installLocation?: unknown }>
    const out: Record<string, string> = {}

    for (const [name, entry] of Object.entries(parsed ?? {})) {
      if (typeof entry?.installLocation === 'string') {
        out[name] = entry.installLocation.replace(/\\/g, '/')
      }
    }

    return out
  } catch {
    return {}
  }
}

// The folder a marketplace's own `marketplace.json` gives a plugin, when it is a folder in the clone.
export const sourceIn = (marketplaceJson: string, name: string): string => {
  try {
    const plugins = (JSON.parse(marketplaceJson) as { plugins?: unknown }).plugins
    const found = Array.isArray(plugins) ? plugins.find(p => p?.name === name) : undefined

    return typeof found?.source === 'string' && found.source.startsWith('./') ? found.source : ''
  } catch {
    return ''
  }
}

export const versionOf = (manifest: string): string => {
  try {
    const version = (JSON.parse(manifest) as { version?: unknown }).version

    return typeof version === 'string' ? version : ''
  } catch {
    return ''
  }
}
