# 🛷 Sleigh or Nay

A holiday "this or that" voting game for Teams calls. Participants open a link and enter a nickname.
They vote on whichever question the host has opened. The host screen-shares a separate host page that
shows who has voted. Clicking **Show results** plays a drumroll, then reveals the results with confetti.

- Participants only ever see the current question, so they can't skip ahead.
- Votes can be changed until the host reveals results, then they lock.
- Results (counts, percentages, and who voted for what) appear **only on the host screen**.
- Refreshing a participant page keeps the nickname and vote.

## Edit the questions

Edit [questions.json](./questions.json). Each question needs a `prompt` and exactly two `options`:

```json
[
  { "prompt": "Is Die Hard a Christmas movie?", "options": ["Yes", "No"] },
  { "prompt": "Real tree or artificial tree?", "options": ["Real", "Artificial"] }
]
```

The app validates this file at startup, and `deploy.ps1` validates it before deploying.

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
2. Share that browser window in Teams. To share the drumroll, turn on **Include sound** when you share.
3. Post the participant URL in the meeting chat. Joined nicknames appear in the lobby.
4. Use the controls in the bottom-right corner (they fade until you hover) or these keyboard shortcuts:

   | Action | Button | Keys |
   |---|---|---|
   | Start / next question | **Start ▶** / **Next ▶** | `→` or `Page Down` |
   | Previous question | **◀ Prev** | `←` or `Page Up` |
   | Reveal results | **Show results** | `R` |
   | Full screen | **⛶** | `F` |
   | Mute or unmute the drumroll | **🔊** | |

Going back to an earlier question keeps its votes. A revealed question stays revealed and locked.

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
teardown.ps1      Delete the Azure resource group
```
