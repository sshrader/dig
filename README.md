# Dig

**Dig it, truck it, wash it. The most gold wins.** A multiplayer gold mining game in the browser, on computers and phones. Free to play, and the coin's creator fees are the prize.

Everybody gets a 15-tonne excavator, a truck and a wash plant on the edge of the same pit. Test the ground to find a pay streak, strip off the topsoil, load the grey gravel into your truck, and it drives itself to your sluice. After seven minutes everybody's gold is weighed, and the prize is split 50/30/20 between the top three. Holes and spoil heaps are real: everybody sees the same ground, and anybody can dig in it. Up to 24 players, and new ground every round. Bots fill empty machines.

The first version, a hunt for three buried boxes, is on the `box-hunt` branch. The pot, claiming, payouts, sign-in and office come from [SOLBR](https://github.com/sshrader/SOLBR).

## Try it on your own computer

Works on Windows, Mac and Linux. Needs [Node.js](https://nodejs.org) 20 or newer. Nothing here costs anything.

```
npm install
npm run demo
```

**`npm run demo`** needs no Solana at all. A pretend chain runs inside the program: fees arrive every few seconds, get claimed each minute, and winners get "paid" in pretend SOL. Open http://localhost:3000, sign in with Phantom and wash an ounce or more. The office is at `/office`, with any password.

**`npm run dev`** is the same site on devnet, with real transactions in test SOL. Run `npm run wallet` first; it finds `prize-wallet.json` by itself. Other settings go in a file called `.env`, one `NAME=value` a line:

```
DEVNET_RPC_URL=https://your-devnet-rpc
```

To get some fees to claim, launch a coin in `/office` and press **Test trade** beside it. That buys and sells it a few times from your own wallet (devnet only). Fees from your first buy at launch go to the launch wallet, not the pot, because they come before the split.

Both need only one signed-in wallet for a round to pay, so you can test alone. Neither will ever run on mainnet. Delete `data` to start over.

## Put it on Railway

1. New Project, Deploy from GitHub repo, `sshrader/dig`. The build and start commands are in `railway.json`. **Run one replica only**, because rounds live in memory. Pick the region nearest your players.
2. Add a **volume** at `/data`. Without it, prizes waiting to be paid are forgotten on every deploy.
3. On your own computer, run `npm run wallet`. It makes a new prize wallet in `prize-wallet.json`. Back that file up and never commit it.
4. Set the variables below, then Settings, Networking, Generate Domain, and set `PUBLIC_URL` to that address.

### Test on devnet first

You can do all of this on your own computer with `npm run dev` and save the hosting. Or on Railway:

Set `ADMIN_TOKEN`, `PRIZE_WALLET_KEY`, `PUBLIC_URL` and `DEVNET_RPC_URL`. Then:

1. Send the prize wallet about 0.5 devnet SOL. The pot shows up on the front page.
2. In `/office`, launch a test coin on pump.fun from a different wallet, press **Test trade** beside it, and then **Claim fees now**. The pot should grow.
3. Set `MIN_WALLETS=2`, play a round from two browsers with two wallets, and check that both were paid after the weigh-in.

### Go live

Set `CLUSTER=mainnet` and `RPC_URL` (a private one). Use a **new** prize wallet, not SOLBR's and not the devnet one, and give it about 0.03 SOL for network fees. Launch from `/office`. Payouts wait for your yes in the office until you set `PAYOUT=auto`. Watch a few rounds before you do.

| Variable | Meaning |
|---|---|
| `ADMIN_TOKEN` | Unlocks `/office`. Make it long and random: it can approve prizes |
| `PRIZE_WALLET_KEY` | The prize wallet's private key. Whoever has it has the pot. Keep nothing else in that wallet |
| `CLUSTER` | `mainnet`, anything else is devnet |
| `RPC_URL`, `DEVNET_RPC_URL` | Private RPC addresses, kept on the server |
| `PUBLIC_URL` | The site's https address, used in the coin's details and the sign-in message |
| `PAYOUT` | `auto` sends prizes by itself, `review` waits for you, `off` pays nothing. Default: `review` on mainnet, `auto` on devnet |
| `PRIZE_PCT` | Share of the pot each round is worth. Default 80. First gets 50% of that, second 30%, third 20% |
| `MIN_PRIZE_SOL`, `MAX_PRIZE_SOL` | Below the first the pot rolls over; no round is ever worth more than the second. Defaults 0.05 and 5 |
| `MIN_WALLETS` | Signed-in wallets a round needs before it pays. Default 4 |
| `MIN_WALLET_TX` | Transactions a wallet needs in its past to win prizes. Default 5 on mainnet, 0 on devnet |
| `PER_IP` | Players from one connection. Default 2 |
| `BLOCKED_WALLETS` | Wallets that can play but not win, such as yours and your team's |
| `PRIZE_SHARE_BPS` | Prize wallet's share of the creator fees of a pump.fun coin launched here. Default 10000 (all of it). You keep the rest |
| `CLAIM_MINUTES`, `MIN_CLAIM_SOL` | How often to claim, and the least worth claiming. Defaults 5 and 0.01. `CLAIM=off` stops it |
| `RESERVE_SOL` | Kept back for network fees. Default 0.02 |
| `PLATFORM_ID`, `DEVNET_PLATFORM_ID` | LaunchLab only. Create it in the office |
| `TOKEN_CA`, `TOKEN_SYMBOL` | The coin, if it was launched somewhere else |
| `ROUND_SECONDS`, `LOBBY_SECONDS`, `FILL_TO`, `MAX_PLAYERS` | Defaults 420, 15, 5, 24 (at most 28, one for each wash plant). `BOTS=off` waits for two people instead |
| `PINATA_JWT`, `PINATA_GATEWAY` | Pins the coin's picture and details to IPFS. Without it they are served from `/data` |

## Where the prize comes from

- **pump.fun (recommended).** The launch writes the prize wallet into the coin's own fee split. Anybody may trigger that split, so the server claims without ever having your launch wallet's key. It works on the curve and after graduation.
- **Raydium LaunchLab.** The platform account made in the office names the prize wallet as the one that collects its platform fee. The server claims that until the coin graduates. Fees from the Raydium pool afterwards are not claimed.
- **A coin launched elsewhere** feeds the pot only if the prize wallet is in its fee split, or launched it.

Each claim is tried on the network first and sent only if it adds to the wallet.

## How a prize is paid

The amounts are fixed when the round starts. At the end everybody is weighed, and the prizes go to the three best among those who can win: signed in with a wallet that may, and with at least 1 oz. Bots and guests are on the scales too, but the prizes pass them by. A place nobody takes stays in the pot, and so does everything when fewer than `MIN_WALLETS` signed-in wallets joined. Gold counts once it has reached the plant.

Each place is a separate prize, filed under its round. The signed transaction is written to `/data` before it is sent, and a new one is made only when the first can no longer land, so a crash or a bad RPC does not pay anybody twice. `test/treasury.test.js` tries that against a node that drops transactions, loses replies and goes away mid-payment.

## Where the gold is, and how anybody can check it wasn't moved

Three old stream beds wind across the site, with rich and poor stretches. The gold lies in the gravel between 1.1 and 2.4 metres down, more of it near bedrock. Every bit of it is tracked: it moves with the earth from ground to bucket to spoil heap or truck, and the tests check that none is made or lost.

Each round has a random secret, and where the gold lies is worked out from it alone (`lodes` and `salt` in `shared/sim.js`). When the round starts, the page gets the secret's SHA-256 (`commit`). When it ends, the secret itself is in the result and in `/api/rounds`.

## How it stays quick

- The server plays the round thirty times a second and has the last word on every scoop. Pages only say what is being pressed.
- The ground is a grid of whole centimetres. The server sends each scoop as a few numbers, and every page plays it with the same code (`shared/sim.js`), so everybody has exactly the same holes. Scoops are numbered, and a page that misses one asks for the ground again.
- Trucks are driven by the server. They steer round holes, heaps and machines, and can always climb through if there is no way round.
- Your own machine moves at once and checks itself against the server's answer. `test/lag.test.js` measures the two at pings up to 250 ms.
- 24 people digging and 100 watching took about 5% of one CPU core and 93 MB in a local test, and each page received about 9 KB a second.
- A slow graphics card gets a plainer picture by itself, or choose with the **Picture** button: `auto`, `sharp` or `fast`. `DIG.stats` in the browser's console shows your ping, frame rate and graphics card.

## Cheating

The server never tells a page where the gold is. It says only what is in your own bucket and truck, the results of your own tests, and how much everybody has washed. A changed page can't drive, dig or test any faster.

What it can't stop is a program that plays well, friends sharing their tests, or one person with several aged wallets and connections. So mainnet starts in `review`, and the office shows each winner's trucks, tests and scoops next to the button that pays them.

The secret is in the server's memory, so whoever runs the server could look. Put your own and your team's wallets in `BLOCKED_WALLETS`.

## Before real money

Giving away money by playing a game is regulated in many places, and the rules turn on things like whether entry is free, how much is luck, and where players live. Entry here is free and never needs the coin, on purpose. Where the gold lies is random, but finding it, stripping it and running the truck well is what wins, so there is less luck here than in the box hunt. That may help, and a regulator may still see it differently. Ask a lawyer before going live.

## Where things are

| Path | What |
|---|---|
| `shared/sim.js` | The rules: ground, digging, gold, machines, trucks, wash plants. Numbers to tune are at the top |
| `shared/wire.js` | The packed messages between page and server |
| `server/arena.js`, `bots.js` | Lobby, the thirty-a-second loop, the weigh-in, house bots |
| `server/treasury.js` | The prize wallet: claiming, the pot, paying. The only file that touches the key |
| `server/index.js`, `launch.js`, `core.js` | Routes and live updates, the launcher's server side, settings and sessions |
| `src/game/` | The page: `digger.js` (the excavator), `ground.js` (soil), `truck.js`, `plant.js` (the wash plant), `site.js` (sky, mountains, trees, camp), `scene.js` (camera, light, flying earth), `field.js` and `predict.js` (network), `input.js`, `sound.js`, `main.js` |
| `src/office.js`, `src/launch/` | The office, and the launch code from Degen4 with its checks before signing |

`npm test` runs the digging, lag, prize wallet and server tests. `npm run test:guard` checks the launch guards against the real SDKs.
