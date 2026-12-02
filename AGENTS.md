# Agent instructions

- Apply `/unslop`. Start every user-facing answer with `🥷: ` followed by a newline.
- Prefix shell commands with `rtk`, using `rtk proxy` when needed.
- Keep credentials and private device backups outside git. Never print secrets.
- Do not clear the panel fault guard without new explicit user authorization. The previous one-time authorization is spent.
- Leave battery warnings disabled until calibration. Distinguish software checks from behavior observed on the device; do not claim measured sleep current or battery runtime.
- Keep code self-documenting through clear names and structure. Comments are prohibited except for one file-header comment describing its purpose and comments explaining unavoidable magic constants. Prefer named constants to those comments. Preserve third-party license notices and required tool directives.
- Keep this file short. Record decisions, verification results and next steps in the relevant project docs or `PROJECT_HISTORY.md`.

## Project reference

`nwsppr` is a Helsinki departures dashboard for the four-color Zectrix NOTE4C, with a home server and Telegram bot.

- Start with `README.md` and `DEPLOYMENT.md` for operation.
- Use `FRAME_CONTRACT.md`, `SERVER_CONTRACT.md` and `SETUP_CONTRACT.md` for interfaces.
- See `HARDWARE_PROOF.md` for hardware evidence and limits, `IMPLEMENTATION_PLAN.md` for the build plan, and `PROJECT_HISTORY.md` for past decisions and experiments.
