# What Uses My RAM

A panel for [Orca](https://github.com/stablyai/orca) that answers one question: what takes this computer's memory now?

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/with-robosled-dark.png">
  <img src="media/with-robosled-light.png" alt="The panel in Orca: 28.6 GB of 32 GB in use, two running commands, two that wait and why, agents by project, and the largest apps.">
</picture>

<sub>A made-up machine, drawn by Orca.</sub>

- **Agents, by project:** Claude Code, Codex, Gemini CLI and others, each with everything it started, and its largest program.
- **Everything else:** the largest apps, compressed memory and the system, down to the total in use.
- **With [Robosled](https://github.com/robosled/robosled):** each test run or build it runs, whose it is and how much it
  may use, and what waits and why. Robosled makes such commands wait until the memory they need is free.

It only shows. It stops, starts and changes nothing.

## Why it asks for full access

Orca has one permission for a plugin that runs any program at all, and calls it full access. This plugin needs it to ask the
system who uses the memory. Every 5 seconds while you see the panel it runs `ps`, `vm_stat`, `sysctl`, `lsof` and
`robosled status --json`, or reads `/proc` on Linux. It changes nothing, writes no file and opens no network connection.
[SECURITY.md](SECURITY.md) lists each program, what is read and where to check it.

## Good to know

- Needs Orca 1.4.248 or later on macOS or Linux. It shows the computer Orca runs on, not the machines you reach through it.
- 1 GB is 1024 MB, as in Activity Monitor.
- An app's figure is its memory in RAM. Programs share some of it and each counts it, so the rows can come to a little
  more than the total. On a Mac, compressed memory is a row of its own, because the system does not say here whose it is.

## Work on it

`npm test` needs only Node, a version that runs TypeScript (tried with 26). With Orca, `orca plugin test` also runs the panel's
tests, `orca plugin dev watch .` loads this folder, and `orca plugin shot . --scenario 'with Robosled'` takes a picture of a made-up
machine.

MIT
