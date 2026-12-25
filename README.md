# What Uses My RAM

A panel for [Orca](https://github.com/stablyai/orca) that answers one question: what takes this computer's memory now?

- **Agents, by project:** Claude Code, Codex, Gemini CLI and others, each with everything it started, and its largest program.
- **Everything else:** the largest apps, compressed memory and the system, down to the total in use.
- **With [Robosled](https://github.com/robosled/robosled):** each test run or build it runs, whose it is and how much it
  may use, and what waits and why. Robosled makes such commands wait until the memory they need is free.

It only shows. It stops, starts and changes nothing.

## What it does on your computer

Orca asks you to approve **full access**, because it has no smaller permission for a plugin that runs a program. This one
runs `ps`, `vm_stat`, `sysctl` and `lsof` (on Linux it reads `/proc` in place of the last three) and `robosled status --json`,
every 5 seconds while the panel is visible. It writes no file, opens no connection and asks Orca for no other access. Of a
program's arguments it keeps only the name of the script that `node`, `python` and the like run. All of it is in `src/system.ts`.

## Good to know

- Needs Orca 1.4.248 or later on macOS or Linux. It shows the computer Orca runs on, not the machines you reach through it.
- 1 GB is 1024 MB, as in Activity Monitor.
- An app's figure is its memory in RAM. Programs share some of it and each counts it, so the rows can come to a little
  more than the total. On a Mac, compressed memory is a row of its own, because the system does not say here whose it is.

## Work on it

`npm test` needs only Node, a version that runs TypeScript (tried with 26). `orca plugin test` also runs the panel's tests, and `orca plugin dev watch .` loads
this folder into Orca. Pictures without Orca: [tools/preview.md](tools/preview.md).

MIT
