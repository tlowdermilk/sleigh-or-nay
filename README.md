---
title: Sleigh or Nay
description: A holiday voting and conversation game for Teams calls.
---

## 🛷 Sleigh or Nay

A holiday "this or that" voting game for Teams calls. Participants open a link and enter a nickname.
They vote on whichever question the host has opened. The host screen-shares a separate host page that
shows who has voted. Clicking **Show results** plays a drumroll, then reveals the results with confetti.

- Participants only ever see the current question, so they can't skip ahead.
- Votes can be changed until the host reveals results, then they lock.
- Results (counts, percentages, and who voted for what) appear **only on the host screen**.
- Refreshing a participant page keeps the nickname and vote within the same game.
- Open-ended questions display on both screens for conversation on the call, without voting or results.

## Edit the questions

Edit [questions.json](./questions.json). Voting questions need a `prompt` and exactly two `options`.
For a conversation question, use an `open` string instead (without `prompt` or `options`):

```json
[
  { "prompt": "Is Die Hard a Christmas movie?", "options": ["Yes", "No"] },
  { "prompt": "Real tree or artificial tree?", "options": ["Real", "Artificial"] },
  { "open": "Best Christmas gift you've ever **given**?" }
]
```

The app validates this file at startup, and `deploy.ps1` validates it before deploying.
Questions appear in file order. Put `open` entries at the end for a conversation finale.
Use **Next** and **Prev** as usual; **Show results** and its `R` shortcut are inactive for open-ended questions.

Wrap words in `**double asterisks**` to make them bold in `prompt` or `open` question text on both screens.
Unmatched markers stay as text. HTML and other Markdown formatting are not supported;
option labels remain plain text.

## Run locally

Requires Node.js 20 or later.

```powershell
npm install
npm start
```

The console prints the participant URL (`http://localhost:3000/`) and a host URL with a random key.
Set `HOST_KEY` to choose your own key, and `PORT` to change the port:

```powershell
$env:HOST_KEY = 'my-secret'; $env:PORT = '3100'; npm start
```

Run the unit tests with `npm test`.

## Deploy to Azure

Requires the [Azure CLI](https://aka.ms/installazurecliwindows) and Node.js. The script installs
production dependencies locally and uploads them with the app. From this folder:

```powershell
.\deploy.ps1
```

The script signs you in if needed, then creates or updates the following resources:

| Resource | Name |
|---|---|
| Resource group | `rg-sleigh-or-nay` (default region `westus3`) |
| App Service plan | `asp-sleigh-or-nay` (Linux, B1, 1 instance) |
| Web app | `sleigh-or-nay-<suffix>` (Node 24 LTS, WebSockets, Always On, HTTPS only) |

It then deploys the app and prints two URLs:

- **Participants**: `https://<app>.azurewebsites.net/`. Paste this into the Teams chat.
- **Host**: `https://<app>.azurewebsites.net/host?key=<HOST_KEY>`. Keep this private.

The host key is generated on the first deploy and stored only as the `HOST_KEY` app setting.
Later deploys reuse it. Use `.\deploy.ps1 -NewHostKey` to rotate it. Other options include
`-Location`, `-AppName`, and `-SubscriptionId` (see `Get-Help .\deploy.ps1 -Full`). If creating
the plan fails with a quota error ("Current Limit (B1 App Service instances): 0"), re-run with a
different `-Location`, such as `eastus2`.

To change questions, edit `questions.json` and re-run `.\deploy.ps1`.

> [!WARNING]
> Votes are kept in memory. A redeploy or app restart resets the game, so don't redeploy during the call.

## Hosting the game

1. Open the host URL in a browser before the call. The key is moved out of the address bar right away, so
   it isn't visible while you share your screen. If you open `/host` without a key, the page asks for it.
2. Share that browser window in Teams. Turn on **Include sound** to share the host-only sound effects
   (join chimes, sleigh bells on each vote, drumroll, and confetti pop). Browsers block sound until you
   click or press a key on the page, so click the host screen once after opening or refreshing it.
   The app plays no music; play your own holiday music from your computer if you like.
3. Post the participant URL in the meeting chat. Joined nicknames appear in the lobby.
4. Use the controls in the bottom-right corner (they fade until you hover) or these keyboard shortcuts:

   | Action | Button | Keys |
   |---|---|---|
   | Start / next question | **Start ▶** / **Next ▶** | `→` or `Page Down` |
   | Previous question | **◀ Prev** | `←` or `Page Up` |
   | Reveal results | **Show results** | `R` |
   | Full screen | **⛶** | `F` |
   | Mute or unmute all sound effects | **🔊** | |

Going back to an earlier question keeps its votes. A revealed question stays revealed and locked.

## Reset the game

To start over (for example, after a test run), restart the game from this folder:

```powershell
.\restart.ps1
```

This restarts the App Service and waits until the restarted app answers healthy from the lobby several times
in a row, so the game is ready when the script finishes (usually under a minute). If Azure rejects the restart
request, the script retries. All votes, reveals, and players are cleared. Refresh the host page afterwards;
participants must enter a nickname again to join the new game, even if their page was closed during
the restart. Add `-Confirm:$false` to skip the prompt.

For a quicker reset without restarting anything, use `.\restart.ps1 -Soft`. It clears the game inside the
running app in about a second and sends participant pages back to the join screen. Pages that were
disconnected during the reset also require a nickname when they reconnect.

## Tear down

When the event is over, delete everything to stop billing:

```powershell
.\teardown.ps1
```

## Project layout

```text
server.js         Express + Socket.IO server, host-key auth, /healthz
src/game.js       Game state logic (no I/O)
test/             Unit tests (node:test)
questions.json    The questions
public/           Participant page (index.html), host page (host.html), styles, and effects
deploy.ps1        Create or update Azure resources and deploy
restart.ps1       Restart the game on Azure (or reset it in place with -Soft)
teardown.ps1      Delete the Azure resource group
```
