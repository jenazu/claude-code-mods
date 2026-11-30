export type Mod = {
  id: string
  name: string
  title: string
  description: string
  command: string
  hasPanel: boolean
  isEnabled: boolean
  scope: string
  // The installed version, and a newer one the marketplace's clone has ('' when none).
  version: string
  latest: string
}

// A mod a marketplace offers that is not installed.
export type Offer = {
  id: string
  title: string
  description: string
  command: string
}

declare module 'claude-code' {
  interface PluginState {
    switchboard: {
      mods: Shaped<Mod[]>
      offers: Shaped<Offer[]>
      hidden: string[]
      note: string
      // The id of the mod a CLI command is running for, or '' when none is.
      busyId: string
    }
  }
}
