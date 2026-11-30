# Switchboard

A Claude Code mod for keeping track of your mods. Type `/mods` and one list opens with every mod you run: its name, what it does, its slash command, and a switch to turn it on or off. A mod that adds a pane or a band to your screen also gets a `Hide panel` button. Mods you add or remove later show up in the list by themselves.

![switchboard](../../assets/switchboard.gif)

*/mods lists every mod. Hide panel on Cache Clock makes its band vanish and tags it "hidden"; Show panel brings it back.*

Once you build, install and test a lot of mods, it is easy to lose track of which ones are on. This is the one place that tells you, and lets you switch one off in the middle of a chat when it gets in the way.

## Use

| Command | What it does |
| --- | --- |
| `/mods` | Open the list (also `/switchboard`, which always works even if `/mods` is taken) |

In the list:

- `● On` / `○ Off` switches a mod on or off. This is the same as `claude plugin disable` and `claude plugin enable`: it is off in every chat, not just this one.
- `Hide panel` / `Show panel` keeps the mod on but stops its pane or band from being drawn. Hidden panels stay hidden until you show them again.
- `Update to x.y.z` shows next to a mod when its marketplace has a newer version, and runs `claude plugin update`. Restart Claude Code to use the new version. The header says how many mods have one.
- `Check for updates` pulls every marketplace again (`claude plugin marketplace update`), so a version pushed since the last pull shows up.
- `Not installed` lists the mods your marketplaces offer that you have not installed, each with an `Install` button (`claude plugin install <mod> --scope user`). Start a new chat to use one.
- While a command runs, only the button you pressed shows `...`.
- `Refresh` reads the list and the marketplaces again. While the list is open the list of installed mods also refreshes by itself every 5 seconds.
- Switchboard itself shows as always on, so you cannot switch off the list you are using.

## What counts as a mod

Any enabled or disabled plugin whose `hooks/hooks.json` names a hooks module: your own mods in `~/.claude/skills`, and mods installed from a marketplace. Plain skills, agents and commands are left out. A mod not installed is offered only when its marketplace keeps it in its own folder (a `./` source), since that is where its files can be read. The row's text comes from the mod's `plugin.json`, and its slash command from the first command the mod registers.

## Limits

- The switch runs `claude plugin enable` or `claude plugin disable` at the scope the mod was installed in, so it changes your settings file, and the list updates at once. In a chat that is already open, a mod you switched off can leave what it had already put on screen (a band above the prompt, say) until you start a new chat, and a mod you switched on may not have its slash command until you start one. To get a panel out of the way right now, use `Hide panel`.
- `Hide panel` on a pane swaps it for a one-line "Hidden" note; the tab stays. On a band above the prompt, the mod itself stops drawing it: Cache Clock, Chat Handoff, Reflect and Screen-Share read the hidden list from Switchboard. Helper Desk draws a pane, so the one-line note covers it. A band from a mod that does not read that list cannot be hidden this way. A status line entry or a toast is never hidden.
- A mod shows `Hide panel` when its code opens a pane or draws a band. The check is a plain search of its source, so a mod that does it in an unusual way may be missing the button.
- Newer versions and mods not installed come from the marketplaces' local clones, as fresh as their last pull; `Check for updates` pulls them.
- No model is called. It runs `claude plugin list --json` (with `--available` when it reads the marketplaces) on your machine. Only `Check for updates`, `Update` and `Install` reach the network, through Claude Code's own commands.

## Install

Copy this folder to `~/.claude/skills/switchboard`, or install it from the repository's marketplace. It loads in every project.
