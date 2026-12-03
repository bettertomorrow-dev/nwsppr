# Agent instructions

- Apply `/unslop`. Start every user-facing answer with `🥷:` followed by a space
  and a newline.
- Prefix shell commands with `rtk`, using `rtk proxy` when needed.
- Keep credentials and private device backups outside git. Never print secrets.
- Do not clear the panel fault guard without new explicit user authorization.
  The previous one-time authorization is spent.
- Leave battery warnings disabled until calibration. Distinguish software checks
  from behavior observed on the device; do not claim measured sleep current or
  battery runtime.
- Keep code self-documenting through clear names and structure. Comments are
  prohibited except for one file-header comment describing its purpose and
  comments explaining unavoidable magic constants. Prefer named constants to
  those comments. Preserve third-party license notices and required tool
  directives.
- Keep this file short. Record decisions, verification results and next steps in
  the relevant project docs.

## Project reference

`nwsppr` is a Helsinki departures dashboard for the four-color Zectrix NOTE4C,
with a home server and Telegram bot.

- Start with [README.md](README.md) for operation and the documentation index.
