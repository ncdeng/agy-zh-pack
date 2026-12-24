<div align="center">

# agy-zh

[简体中文](README.md) | [English](README.en.md)

A usage HUD for Antigravity Desktop: quotas, cost, context, cache and speed, right above the input box.<br>
8 palettes and 3 shapes that follow light and dark mode. Optional Simplified Chinese for the plugin marketplace and UI. For Windows and macOS.

[![Download](https://img.shields.io/github/v/release/ncdeng/agy-zh-pack?label=download&color=D97757)](https://github.com/ncdeng/agy-zh-pack/releases/latest)
[![License](https://img.shields.io/github/license/ncdeng/agy-zh-pack)](LICENSE)
![Windows](https://img.shields.io/badge/platform-Windows-0078D6)
![macOS](https://img.shields.io/badge/platform-macOS-555555)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hud-en-dark.png">
  <img src="docs/images/hud-en-light.png" alt="The HUD above the input box: model, context, cache hits, cost, time to first token, speed, 5h and weekly quotas, with two subagents below (sample data)">
</picture>

</div>

## Highlights

- **Usage at a glance**: two lines show the model (with the name the API actually returns), context, cache hits, conversation cost, today's cost, time to first token, output speed, and the 5h and weekly quotas. Each subagent gets its own line. You can turn off each item.
- **8 palettes × 3 shapes**: Cometix (the default, from the cometix preset of Haleclipse's ccline), Catppuccin, Tokyo Night, Rosé Pine, Gruvbox, Nord, Dracula and Mono. Shapes: `plain`, `pill` and `powerline`; quota bars: `thin`, `cells` and `ring`. You can pick your own colors for cost, 5h quota, weekly quota and alerts.
- **Will the quota last**: projects how much of each quota you will have used at reset, and when it runs out if it will. From your spending, it also estimates what the full 5h and weekly quotas are worth. If you switch accounts, each account is estimated separately.
- **Cache misses**: finds large calls that missed the cache, and shows the extra cost and the cause (a pause, a compaction, a model switch).
- **Daily usage panel**: cost for 7 days, 30 days or all history, tokens and quota per day, every call in detail, and output speed per model.
- **agy CLI included**: CLI calls count toward cost, call details and quota estimates.
- **Compaction viewer**: click `↻3×` after the context to see what the agent still has after an automatic compaction.
- **Signed updates**: click "Update" in the plugin panel; the plugin checks the author's signature and every file before it installs. Automatic updates are optional. The dictionary and prices update online every 6 hours.
- **Optional Chinese UI**: when Antigravity uses its official Chinese, the plugin adds what it leaves in English: the descriptions of slash commands and skills, the plugin marketplace, the Swarm panel and the times in the sidebar. When the UI is in English, the bundled dictionary of nearly 4000 entries translates it. Conversations, code and file names stay as they are.

The HUD, its tooltips, the daily usage panel and the plugin panel are in English. The installer messages are in English too, unless the system language is Chinese.

## Preview

**8 palettes**, light on the left and dark on the right:

![The HUD in 8 palettes, light on the left and dark on the right](docs/images/palettes.png)

<table>
  <tr>
    <th width="60%">Daily usage</th>
    <th width="40%">Plugin panel</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/usage.png" alt="Daily usage panel" width="100%"><p>Cost per day, colored by model. The bottom lines show the extra cost of cache misses, the projected use of each quota, and what the full quota is worth. Click a row to see every call of that day.</p></td>
    <td valign="top"><img src="docs/images/panel-today-en.png" alt="Today and the last 7 days in the plugin panel" width="100%"><p>Today's cost, quota, speed and cache. A tile turns yellow when something is off.</p></td>
  </tr>
</table>

## Install

First install Antigravity and sign in once. Then copy the line for your system and run it.

**Windows**

1. Open PowerShell: press the Windows key, type `PowerShell`, and press Enter.
2. Paste this line and press Enter:

   ```powershell
   irm https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.ps1 | iex
   ```

3. From now on, open Antigravity from the Start menu, desktop or taskbar icon. The installer adds `--remote-debugging-port=0` to these shortcuts.

Antigravity can stay open during the install. If it was started without that flag, the installer asks you, and after you press Enter it reopens Antigravity.

**macOS**

1. Open Terminal: press Command + Space, type `Terminal`, and press Enter.
2. Paste this line and press Enter:

   ```bash
   curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash
   ```

3. The installer asks whether to create a launcher `Antigravity (agy-zh).app` in `~/Applications` (press Enter to create it, then drag it to the Dock to launch with the debugging port on the first try) and whether to reopen Antigravity automatically when started without the flag from other entry points (press Enter for yes).

The line downloads the newest plugin files and installer, and checks the author's signature and every file before it installs. If the download fails, replace `cdn.jsdelivr.net` in the address with `fastly.jsdelivr.net` and try again.

After the install, open **agy-zh** from the "Plugins" menu at the top right of Antigravity.

- The Chinese UI turns on by itself only when the system language is Chinese. In other languages the interface stays in English. You can change this at any time with the "Chinese UI" switch in this panel. Upgrades keep the current setting.
- To get a new version later, click "Update" in this panel.

<details>
<summary>Install from the zip package</summary>

1. Download `agy-zh-pack-v<version>.zip` from [Releases](https://github.com/ncdeng/agy-zh-pack/releases/latest) and extract it anywhere.
2. Windows: double-click `一键安装.cmd`. If "Windows protected your PC" appears, click "More info", then "Run anyway".
3. macOS: open Terminal, type `bash` and a space, drag `一键安装.command` into the window, and press Enter.

`一键安装` means install, and `一键卸载` means uninstall.

If you installed from the zip, keep the extracted folder: you need it to uninstall.

</details>

<details>
<summary>Upgrade from v1.x ("中文美化包")</summary>

Run the line above once (or download the new package and run `一键安装` once). Your daily records and look settings move over automatically, and the old auto-start entries are removed.

</details>

## Status bar

The HUD is this status bar above the input box.

![The usage status bar above the input box: two lines for the main agent, one line per subagent](docs/images/statusbar.png)

| Line | Example | Meaning |
|---|---|---|
| First | `Gemini 4 Neon · XHigh` | Model: UI name and thinking level. When the model name the API returns does not match the UI name (usually a new model in a gray test), it follows in yellow, for example `· gemini-3.8-flash-n`. When they match, it is only in the hover text |
| | `61% · 311k · ↻3×` | Context: used share and tokens; the icon is a ring that fills up. `↻3×` means 3 automatic compactions; click it to open the compaction viewer |
| | `98% hit` | Cache hit rate of the last call |
| | `$4.49` | Total cost of this conversation, subagents included. A red badge appears when a single call costs $0.50 or more |
| | `$12.80 today` | Today's cost since midnight, all conversations and agy CLI. Click it to open the daily usage panel |
| | `running` | The model is generating |
| Second | `11.4s` | Time to first token |
| | `74 tok/s` | Output speed |
| | `18% · 19:41` | 5h quota: used share and reset time |
| | `41% · Thu 09:41 · ↓3%` | Weekly quota: used share, reset time, and how far ahead (↑) or behind (↓) an even pace |
| Subagent | `├ worker · Swarm Worker (rev-neon) … ● 9m37s` | One line per subagent: type and task, model, context, hit rate, cost, and state (run time, `waiting` or `✓ done`) |

You can turn off each item under "Display → Items shown in the status bar" in the plugin panel. All items are shown by default. An item that is turned off is also hidden in the subagent rows.

The text of the status bar and the daily usage panel is in English by default. To get Chinese, choose "中文" under "Display → Status bar and panel language" in the plugin panel, or click "中文" on the `theme` page of the daily usage panel. Model names, `tok/s` and `TTFT` stay the same. Tooltips and the plugin panel are in English unless you choose "中文" here, turn on the Chinese UI, or use a Chinese system. "Chinese UI" is a separate switch for the Antigravity interface itself.

## Look

Click `theme` at the top right of the daily usage panel. Changes apply at once, in all windows.

![3 shapes and 3 quota bars: plain · thin, pill · cells, powerline · ring](docs/images/skins.png)

| Option | Values | Default |
|---|---|---|
| Palette | Cometix, Catppuccin, Tokyo Night, Rosé Pine, Gruvbox, Nord, Dracula, Mono | Cometix |
| Style | `plain` with dividers; `pill` rounded blocks; `powerline` arrow blocks | `plain` |
| Quota bars | `thin`, `cells` (10 cells), `ring`, `none` | `thin` |
| Detail | `compact`, `full` (context with its limit, cache with token count) | `compact` |
| Icons | `material`, `outline`, `unicode` (no icon font), `off` | `material` |
| Per-item icon | Each item has one alternative icon, for example a three-step gauge for output speed | Default icons |
| Language | `English`, `中文` (text of the status bar and this panel) | `English` |

- You can also change the palette under "Display → Palette" in the plugin panel. The status bar, the daily usage panel and the plugin panel share one palette.
- "Custom…" lets you change 4 main colors: cost, 5h quota, weekly quota, and alert / over quota. Light and dark themes are stored separately. Click "Revert to <palette>" or any palette to go back to its colors.
- Cometix is the default palette of this project. Its name and look come from the cometix preset of ccline; its colors are based on Catppuccin.

## Quota estimates

The `theme` page of the daily usage panel has two quota options:

- Quota source: follows the model by default. Pick Gemini when you use an external API model, and the HUD keeps showing your Gemini 5h and weekly limits. Only Antigravity limits are shown, not external API balances.
- Quota number: used (default) or left. The Antigravity UI shows what is left.

The HUD shows one quota group at a time. The other group (for example Claude/GPT) is in the Today card of the plugin panel.

At the bottom of the daily usage panel, one line per quota, for example:

```
Gemini 5h · 1% → est 7% · resets 21:03 · cap ≈ $170
Gemini weekly · 7% → est 47% · resets Thu 15:03 · cap ≈ $2,055 ↺
```

| Text | Meaning |
|---|---|
| `7% → est 47%` | 7% used; at the current pace, 47% at reset |
| `full 12-1 20:00` | At the current pace, the quota runs out at this time |
| `cap ≈ $2,055` | What the full quota is worth = cost in this cycle ÷ used share |
| `(rough)` | Less than 5% used, or less than 1 day into the week: the number is rough |
| `↺` | This cycle started after an early reset |
| `not started` | This group has not been used in this cycle |

- For the weekly quota, the pace is the last 24 hours (at least 6 hours of readings), or the week's average if there is no such data. For the 5h quota, the pace is the average over this 5-hour window, starting 30 minutes in.
- Cost uses standard API prices; tokens are projected in the same ratio. The tooltip shows money and tokens, and the cap of each of the last 4 weekly cycles. A smaller cap can mean that the quota got tighter.
- Quota readings come from the same interface as the "View usage" menu; reading them uses no quota. After model use, the plugin reads every 5 minutes, or every 15 minutes when the window is in the background. Without use, it reads once an hour, and not at all in the background. When you open "View usage", the plugin uses that result. The tooltip shows the time of the reading.
- Quotas belong to the account. With family sharing, or when other computers use the same account, `cap` is too low and `est` is too high.
- If you switch accounts during a cycle, `cap` uses only the periods when the current account was in use: the cost in these periods ÷ the used share added in these periods. It appears after the account has used 5% more; until then the line says `cap: waiting (account switched)`. Today's cost and the daily totals still include all accounts on this computer.

## Cache misses

In each conversation, every call is compared with the last call of the same model that had 20k or more input tokens. If the earlier context should have come from the cache but was charged at full price, the call is a miss. Extra cost = missed tokens × (input price − cache read price).

| Cause | Shown as | Rule |
|---|---|---|
| Model switch | `model switch` | The model appears in the conversation for the first time |
| Compaction | `compaction` | A compaction happened in between, or the input is 40% or more smaller |
| Your pause | `your pause` | 1 minute or more passed, with a message from you in between |
| Agent pause | `agent pause` | 1 minute or more passed, with no message from you (long command, approval, subagent) |
| Pause (agy CLI) | `pause` | CLI calls cannot tell whether you sent a message in between |
| Other | `other` | A miss within 1 minute |

On the author's computer, 4143 calls from 11-17 to 11-24: with less than 30 seconds between calls, Gemini hit the cache 90%–95% of the time; after 2–5 minutes, 59% of Hydrogen calls and 41% of Carbon calls missed completely. In those 7 days, misses cost about $161 extra, 39% of the total.

## Daily usage panel

Click `$x today` in the status bar to open it. Click again or press `Esc` to close it.

![Daily usage panel](docs/images/usage.png)

| Part | Content |
|---|---|
| Top | Today's cost, calls, tokens and cache hit rate; at the right, the account (masked email), `speed` and `theme` |
| Chart | Cost per day for `7d`, `30d` or `all`, colored by model. `↺` marks a day when a quota was reset early |
| Table | Cost, conversations, calls, tokens, hit rate and weekly quota used, per day. Click a row to open that day's calls |
| Call details | Time, conversation, model, cost, tokens, hit rate, speed and time to first token for each call. Group by conversation or by model; show only cache misses or only agy CLI. Calls of $0.50 or more are red |
| speed | Median output speed per hour and per day; marks a model that is 40% or more slower than usual |
| Bottom | Total and daily average for the range; extra cost from cache misses today; one line per 5h and weekly quota: used → estimate, reset time, `cap ≈` |

After the install, the plugin backfills earlier days from the local conversation databases (backfilled days have no quota records). History is kept for 400 days.

## Plugin panel

<img src="docs/images/panel-en.png" alt="Plugin panel" width="420">

| Section | Content |
|---|---|
| Top | Version and a status dot. A banner with a "restart with flag" or "update" button appears when the debugging port is missing or a new version is out |
| Today | Four tiles: cost; 5h and weekly quota for the current model group (solid = used, light = projected use at reset, with spent money and the estimated full quota below); output speed in the last hour against usual; extra cost from cache misses. A tile turns yellow when something is off |
| Current conversation | Total cost, context, compactions, cache hit rate |
| Last 7 days | Switch between cost per day (click a bar for that day's calls) and output speed per hour |
| Display | Chinese UI and status bar switches; status bar and panel language; status bar items; palette |
| Updates and startup | Plugin version and "Check"; the switch for automatic plugin updates; online dictionary and prices; what to do without the debugging port |
| Advanced | Running state, file and signature check, memory, untranslated UI text |

## Cost

Cost = tokens × the public standard API prices of Google / Anthropic, in US dollars. Subscriptions are charged against quotas; these amounts are estimates for comparison.

<details>
<summary>Price table (USD per million tokens)</summary>

| Model | Input | Cache read | Output (incl. thinking) |
|---|---|---|---|
| Gemini 4 Neon (incl. Orchestrator (Neon) planning) | $3 | $0.15 | $15 |
| Gemini 4 Carbon / Argon (incl. Orchestrator planning) | $2 ($4 from 12-01) | $0.10 ($0.20 from 12-01) | $10 ($20 from 12-01) |
| Gemini 4 Hydrogen (incl. Orchestrator executor) | $1.50 | $0.075 | $7.50 |
| Gemini Helium | $1.50 | $0.075 | $7.50 |
| Gemini 3.8 Flash | $0.75 ($1.50 from 2027-01-01) | $0.075 ($0.15 from the same day) | $3.75 ($7.50 from the same day) |
| Claude Opus 5.5 | $4 | $0.20 | $20 |
| Claude Sonnet 5.5 | $2 | $0.10 | $10 |

- Claude cache writes use the 5-minute cache price: Opus 5.5 $5, Sonnet 5.5 $2.50.
- `gemini-4-hydrogen-tiered-high` (used by the browser subagent) uses the Gemini 4 Hydrogen price, and `gemini-helium-tiered-xhigh` (used by subagents) uses the Gemini Helium price. GPT-OSS 120B has no price and is not counted.
- Sources: Google AI Studio pricing page (2026-11-16; Neon 2026-11-19; Helium 2026-12-20), Anthropic official prices (2026-11-03). Claude runs through Google Vertex in Antigravity.
- Prices come from the online table `data/prices.json`, which GitHub Actions checks against the official pricing pages every day. If it cannot be downloaded, the built-in `PRICES` in `statusbar.js` are used.
- Each call counts on the day it started, at that day's price. `/btw` and forked conversations count only their own calls, not the copied ones.

</details>

## Chinese UI

The plugin follows the display language of Antigravity. When you change it under Settings → Appearance → Language, the plugin changes with it at once:

| Display language | What the plugin translates |
|---|---|
| Simplified or Traditional Chinese (official) | What the official text leaves in English: the descriptions of slash commands and skills, the plugin marketplace, the Swarm panel, the times in the sidebar and more. The rest is the official text |
| English | The whole UI, with the bundled dictionary |
| Other languages | Only the Swarm panel |

The official Chinese is rolling out in stages from Antigravity 2.43.0. While Settings has no Language option, the UI is in English and the plugin dictionary is used.

How the plugin dictionary translates:

| Content | What happens |
|---|---|
| Menus, settings, buttons, hints, errors | Translated. Hover over an error to see the English original, for searching and bug reports |
| Swarm panel | UI text is translated; goals, tasks and messages written by agents stay as they are |
| Antigravity feature names | Artifact, Turbo, Coordinator and Swarm stay in English, as in the official docs; so do terms like MCP, URL and token |
| Names you or others chose | Conversation titles, project names, files and paths, branches and MCP server names are not translated |
| Single words with more than one meaning | For example Plan, Type and Space stay in English |

- **Official translations as a fallback**: when the UI is in English, text that the dictionary does not cover is filled in from the official Chinese catalog bundled with Antigravity: about 4,100 full strings plus about 1,300 patterns with numbers and names. The dictionary always comes first; the formal "您" in the official text becomes "你". The catalog is read only from Antigravity on your computer; it is not uploaded or shared. Text written by the agent (the status line, task titles and so on) is not changed by these patterns. Turn it off under "Display → Fill in with official translations" in the plugin panel.
- **Plugin marketplace**: descriptions, example prompts and skill descriptions of 168 plugins are translated; brand names and each plugin's own README stay in English. The translations are a separate file that is not part of the package: about 0.4 MB is downloaded when this is on. Turn it off under "Display → Translate the plugin marketplace" in the plugin panel, and nothing is downloaded.
- HUD only: turn off "Chinese UI" in the plugin panel. This also turns off the marketplace and Swarm translations. Translation only: turn off "Show usage status bar".
- When the UI is in English, press `Ctrl+Alt+E` (`Ctrl+Option+E` on macOS) to switch between the translation and the original text.
- UI text with no translation is recorded in `i18n-missing.json` in the data folder, on your computer only. Text that the agent writes, such as task descriptions, steps and plans, is not recorded. You can view and clear it under "Advanced" in the plugin panel. To help with the dictionary, pick the UI text from it and paste it into an issue.
- Some descriptions on the settings page come from the Antigravity backend. When the backend changes them, they show in English until the dictionary catches up.

## Updates

**Dictionary and prices** download from this repository every 6 hours. The plugin asks `api.github.com` for the latest commit on main, then downloads `i18n/zh-CN.json`, `i18n/zh-CN.rules.json`, `data/prices.json` and `data/meta.json` at that commit from jsDelivr (fallback: `raw.githubusercontent.com`).

- Downloads use Antigravity's own network and proxy settings, without cookies. When no Antigravity window is connected, the plugin downloads by itself.
- Dictionary entries are inserted as text only; prices are used as numbers only. Files with a bad format, 20% fewer entries, or out-of-range prices are not used.
- Online entries override bundled entries with the same key.
- Set "Dictionary and prices" to "Off" in the plugin panel to stop all of this, including the new-version check.

**New versions** install when you click "Update". If you turn on "Update the plugin automatically" in the plugin panel, a new version installs 1 day after its release, and a message at the bottom of the window tells you once. The steps are the same:

1. Download that version's signed manifest `plugin-manifest.json` and check its Ed25519 signature with the public key in the plugin.
2. Download each file and check its sha256 and size.
3. When everything matches, back up the current files to `backup/v<version>/` in the data folder, then replace them. On an error, restore from the backup.
4. The plugin restarts by itself (about 2 seconds). Antigravity stays open.

With v2.0.28 or earlier on Antigravity 2.40.0 or later, the panel cannot find new versions. Run the command in [Install](#install) again to get the latest version; your usage records and settings are kept.

The signing key exists only on the author's computer. The public key fingerprint is `246b2f1a387df2c5`. Changed code on GitHub cannot be installed without the signature.

## Debugging port

The plugin changes the UI through the Chromium remote debugging port of Antigravity. From Antigravity 2.33.0, this port exists only when Antigravity starts with `--remote-debugging-port`.

- **Windows**: the installer adds `--remote-debugging-port=0` (random port) to shortcuts whose target is `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe`. When an Antigravity update rewrites the shortcuts, the plugin adds the flag back.
- **macOS**: Antigravity opened directly from the original Dock icon or Launchpad does not have the flag. The installer can optionally create a lightweight launcher `Antigravity (agy-zh).app` in `~/Applications` (drag it to the Dock instead of the original icon; `Antigravity.app` itself is not modified).

When Antigravity started without the flag, the plugin confirms the missing flag after about 3–5 seconds and acts as set in the panel (if the flag is present and the port is merely slow, it keeps a 20-second buffer and never relaunches):

| Setting | What it does |
|---|---|
| Ask (Windows default) | Asks whether to reopen Antigravity now |
| Reopen automatically (recommended on macOS) | Closes Antigravity normally and opens it with the flag, in about 6 seconds. Conversations are kept; running tasks stop |
| Do nothing | Nothing; the UI stays in English |

To check the Windows shortcuts:

```powershell
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\agy-zh-pack\debug-port.ps1" -Mode check
```

## Data

| Location | Path |
|---|---|
| Plugin folder | `~/.gemini/config/plugins/agy-zh-pack` (Windows: `%USERPROFILE%\.gemini\config\plugins\agy-zh-pack`) |
| Data folder | `~/.gemini/antigravity/plugin_data/agy-zh-pack` (Windows: `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-zh-pack`) |

Files in the data folder:

| File | Content |
|---|---|
| `usage-history.json` | Cost, calls, tokens, quota share and speed summary per day |
| `cost-day.json` | Today's cost per conversation |
| `quota-samples.json` | Quota readings (8 days) |
| `cli-index.json` | Days with calls for each agy CLI conversation database |
| `look.json` | Look settings and the online update switch |
| `settings.json` | What to do without the debugging port |
| `i18n-missing.json` | Untranslated UI text |
| `official-i18n.json` | Entries and patterns built from the official Chinese catalog bundled with Antigravity (saved per frontend version, replaced after an Antigravity update) |
| `remote/` | Downloaded dictionary and prices |
| `inject.log`, `relaunch.log` | Logs |

- No conversation content is stored. For the account, only the masked email and an ID (a hash of the email) are stored. To know when you switched accounts, the plugin reads the sign-in lines in the agy CLI logs; the email is used only to compute the ID.
- Updates replace the plugin folder; the data folder stays.
- Conversation databases, quotas and the account are read only. Nothing sent to Google is changed.
- Network access has three uses only: the icon font from Google Fonts; online dictionary and prices; downloading a new version when you click "Update".
- The plugin panel API listens only on `127.0.0.1` and needs the token that Antigravity gives it.

## Risks

- Section 6 of the Antigravity additional terms of service does not allow "using the Service in connection with products not provided by us". With a third-party plugin, your account can be suspended.
- The debugging port is open on `127.0.0.1`. Other programs on your computer can control Antigravity windows through it.
- "Reopen automatically" closes Antigravity, and running tasks stop. Choose "Ask" or "Do nothing" to avoid this.
- The plugin depends on internal page structure and interfaces of Antigravity. After an Antigravity update, some features can stop working, and new UI text shows in English first.

## Uninstall

Run the line for your system:

- Windows (PowerShell):

  ```powershell
  $env:AGY_ZH_ACTION='uninstall'; irm https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.ps1 | iex
  ```

- macOS (Terminal):

  ```bash
  curl -fsSL https://cdn.jsdelivr.net/gh/ncdeng/agy-zh-pack@main/package/install.sh | bash -s uninstall
  ```

If you installed from the zip, you can also run `一键卸载` in the extracted folder (on Windows, double-click `一键卸载.cmd`; on macOS, run `一键卸载.command` with `bash` in Terminal). The uninstaller:

- Removes the flag from the shortcuts and deletes the plugin folder. Reload the Antigravity window to get English back.
- Asks whether to delete the data folder too. Keep it to continue your records after a reinstall.
- If you used the "author's theme" (v2.0.16 and earlier), asks whether to restore your original colors.

## Requirements

- From Antigravity 2.40, use v2.0.29 or later; for 2.35 to 2.39, use v2.0.12 or later. Tested with Antigravity 2.41.1; see [docs/testing.en.md](docs/testing.en.md) for what each version was tested on.
- The plugin runs on the Node bundled with Antigravity. No separate Node.js is needed.
- The icon font loads from Google Fonts. If it cannot load, choose `unicode` icons in the look settings.

## Development

```bash
node --test "tests/*.test.mjs"      # unit tests (Node.js 22.13+)
node tools/dev/probe.mjs all        # with Antigravity open, check the plugin in the real UI
```

How the plugin starts, injects and reopens Antigravity, how to run from source, package and release, and what each file does: see [docs/development.en.md](docs/development.en.md).

## Credits

- The status bar look and its English wording follow the cometix preset of [CCometixLine](https://github.com/Haleclipse/CCometixLine) (ccline) by Haleclipse; the look layers (palette, style, bars, detail) and the context ring follow ccline v2. No ccline code is used. Thanks to Haleclipse for such a good-looking status bar.
- The 5h and weekly quota display follows agyline.
- Palette colors come from the public definitions of [Catppuccin](https://catppuccin.com), [Tokyo Night](https://github.com/folke/tokyonight.nvim), [Rosé Pine](https://rosepinetheme.com), [Gruvbox](https://github.com/morhetz/gruvbox), [Nord](https://www.nordtheme.com) and [Dracula](https://draculatheme.com) (light is the official Alucard). Nord has only a dark version; its light version darkens the pale colors.
- Icons: the status bar uses Material Symbols (Apache License 2.0); the plugin icon (a four-point star with an orbit) is drawn by this project; the alternative model icon is meteor from [Font Awesome Free](https://fontawesome.com) 6.7.2 ([CC BY 4.0](https://fontawesome.com/license/free), Fonticons, Inc.).

## License

[MIT](LICENSE)

This is an unofficial project with no connection to Google. Antigravity is a product of Google. The keys in the dictionary `zh-CN.json` are the original English UI text of Antigravity, used to find the text to translate.
