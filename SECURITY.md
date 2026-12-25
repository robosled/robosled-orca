# Security

## Why this plugin needs full access

A panel in Orca cannot run programs. A plugin that must run one needs a worker, and Orca gives every worker the same
permission: full access, "like any app you install". There is no smaller one for "may run `ps`". So Orca's warning names
everything such a plugin could do, and you have to trust the code. There is little of it: a handful of short files, listed below, with no
dependencies, no build step and nothing minified.

## What it does with it

While you see the panel, every 5 seconds, it runs these programs by their full path, without a shell, for 5 seconds at most each:

| Program | For what |
|---|---|
| `/bin/ps` | each process's number, parent, memory and program; for `node`, `bun`, `deno`, `python` and `ruby` also the arguments, of which only the name of the script is kept |
| `/usr/bin/vm_stat`, `/usr/sbin/sysctl` (Mac) | memory in use, swap, memory pressure |
| `/usr/sbin/lsof` (Mac) | the working folder of each coding agent, once, to name its project |
| `/proc` (Linux) | the same: memory in use, and each agent's working folder |
| `robosled status --json` | what Robosled runs and what waits; only if `robosled` is installed |

`robosled` is looked for in the folders of `PATH` and the usual places of its installers, never in the current folder.

## What it does not do

- It sends nothing: no network connection, no telemetry, no update check. The link to Robosled's page opens in your browser, when you press it.
- It writes no file and stores nothing, in Orca or outside.
- It stops, starts and changes no process, and installs nothing.
- It opens no file of your projects, and reads no terminal, prompt, chat, key or environment of another program.
- It asks Orca for no other access. Orca shows this as "No other access".

## Where to check it

- `src/system.ts`: every program it runs and every file it reads. No other file does either.
- `src/worker.ts`: answers the panel.
- `src/model.ts`: turns the answers into rows.
- `src/panel.tsx`: draws them. It runs in Orca's sandbox, without access to programs, files or the network.

## Reporting a problem

Report it privately: on this repository's **Security** tab, choose **Report a vulnerability**. Please do not open a public issue for it.
