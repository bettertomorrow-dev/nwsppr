# nwsppr

![NWSPPR, smart e-ink fridge magnet firmware in progress. A NOTE4C displays Helsinki departures. Send feature requests via Issues.](docs/assets/nwsppr-header.png)

nwsppr turns a four-color Zectrix NOTE4C into an e-ink departure board for
Helsinki public transport. Press BOOT to see when your ride leaves. Use a
private Telegram bot to choose stops and routes and preview the display.

## Set up with a coding agent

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

[Original implementation plan](docs/ARCHIVE_IMPLEMENTATION_PLAN.md)
