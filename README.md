# nwsppr

![NWSPPR, smart e-ink fridge magnet firmware in progress. A NOTE4C displays Helsinki departures. Send feature requests via Issues.](docs/assets/nwsppr-header.png)

## Now

A Helsinki public transport departures display for the four-color Zectrix
NOTE4C. The device fetches a timetable from your home server when you press
BOOT, refreshes its e-paper screen, then returns to deep sleep. A private
Telegram bot manages stops, routes, directions and display labels, and sends
timetable previews.

## Then

An informer that presents data from different sources, such as weather,
calendar, and currency rates, in an opinionated way.

## Hardware

[Buy the four-color Zectrix NOTE4C on AliExpress](https://s.click.aliexpress.com/e/_EI1xVJy)

This is an affiliate link. If you buy the device through it, you help support
upcoming videos and projects.

## Set up with a coding agent

We tested flashing on one four-color NOTE4C. Before writing firmware, follow the
[flash procedure](docs/DEPLOYMENT.md#flash-the-application) to confirm that your
partition table matches and your device boots from OTA slot 0.

Clone the repository and open it in a coding agent with terminal access.

```sh
git clone https://github.com/bettertomorrow-dev/nwsppr.git
cd nwsppr
```

Ask the agent to follow the [deployment guide](docs/DEPLOYMENT.md).

```text
Follow docs/DEPLOYMENT.md to install nwsppr on my NOTE4C and home server.
```

You'll need a Linux host with Docker Compose, a USB data cable, 2.4 GHz Wi-Fi,
an HSL Routing API key, and a Telegram bot token from BotFather. The deployment
guide covers flashing, server setup, and pairing.

## HSL departures for agents

The optional [private MCP service](docs/DEPLOYMENT.md#private-hsl-mcp) lets an
agent find platforms with `search_stops` and check schedules, predictions and
alerts with `next_departures`. In your authorized private Telegram chat, use
**MCP** or `/mcp` to get a setup prompt containing a dedicated bearer token.
Treat the entire reply as a credential.

## Feedback

Report bugs and request features in
[GitHub Issues](https://github.com/bettertomorrow-dev/nwsppr/issues). For a
setup problem, include your commit hash, NOTE4C variant, and the step that
failed. Keep your `.env`, pairing string, and flash backups private.

[Original implementation plan](docs/ARCHIVE_IMPLEMENTATION_PLAN.md)
