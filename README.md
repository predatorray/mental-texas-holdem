# Mental Texas Hold'em

![License](https://img.shields.io/github/license/predatorray/mental-texas-holdem)
![Build Status](https://img.shields.io/github/actions/workflow/status/predatorray/mental-texas-holdem/ci.yml?branch=master)
[![codecov](https://codecov.io/github/predatorray/mental-texas-holdem/graph/badge.svg?token=WM14oj4huI)](https://codecov.io/github/predatorray/mental-texas-holdem)

![screenshot](docs/screenshots/table.png)

Mental Texas Hold'em is a **Peer-to-Peer**, **serverless** Texas Hold'em game that runs purely in browsers using WebRTC.
Play your friends, AI bots running in your own browser, or both at the same table.

Play a live demo [here](https://www.predatorray.me/mental-texas-holdem/).

## Highlights

### Serverless

The game is built on top of [dandelion-mesh](https://github.com/predatorray/dandelion-mesh),
a WebRTC-based peer-to-peer mesh networking library that provides reliable communication
without any central server. No peer-to-peer data goes through a server once connections are established.
Technically, there is no "Game Server" running in the background.
Instead, every player is involved in "serving" the game,
including shuffling the deck and dealing cards.
The host, who creates the game, merely acts as a hub that proxies the data sent by those
who join the game later.

![serverless](https://github.com/predatorray/mental-texas-holdem/blob/assets/serverless-diagram.png?raw=true)

### Fairness

You may ask, *is it still a fair game*? Well, here is the most interesting part of this project.

The game ensures fairness using a cryptographic protocol called **Mental Poker**,
which allows two or more players to play a fair game of poker without a trusted third party.

For a full explanation, you can check out the [Mental Poker Wikipedia](https://en.wikipedia.org/wiki/Mental_poker).
Here’s a simplified overview:

1. There are two players, Alice and Bob.
2. Alice and Bob shuffle and encrypt the deck one after another using a commutative encryption algorithm.
3. Then, they decrypt the deck using their private keys and encrypt each card individually using different keys.
4. Finally, the deck is shuffled and double-encrypted by Alice and Bob.
   No player can view the card values unless both players agree to share their private keys for a card.

The commutative encryption algorithm can be described as follows:

$$
\begin{align*}c &= &f_{k_2}(f_{k_1}(m)) &\equiv& f_{k_1}(f_{k_2}(m))\\\\m &= &f_{k_2}^{-1}(f_{k_1}^{-1}(c)) &\equiv& f_{k_1}^{-1}(f_{k_2}^{-1}(c))\end{align*}
$$

where,
- $m$ is the plaintext (the Card),
- $c$ is the double-encrypted ciphertext,
- $k_1$ and $k_2$ are the keys of the players Alice and Bob,
- $f_{k_n}$ and $f_{k_n}^{-1}$ are the encryption and decryption functions using key $k_n$,

This cryptographic protocol guarantees that no one can know the card values until they mutually decrypt the deck.

This protocol is implemented in the separate project: [mental-poker-toolkit](https://github.com/predatorray/mental-poker-toolkit),
also available on [NPM](https://www.npmjs.com/package/mental-poker-toolkit).

### AI bots

The host can seat AI bots next to (or instead of) human players, so a game can be **local only**
(you against bots, no network needed) or **mixed** (remote friends over WebRTC plus bots).

- **Brains:** the browser's built-in `LanguageModel` (Prompt API, e.g. Gemini Nano in Chrome) by
  default; optionally any OpenAI-compatible endpoint or the Anthropic API with your own API key;
  or a built-in rule bot. When the built-in model is not available the rule bot takes over.
  API keys stay in your browser and are only sent to the provider you chose.
- **Characters:** pick a persona (maniac, shark, cowboy, …) and/or add your own strategy prompt.
- **Bots are real players, not a cheat:** every bot is a full peer running in the host's tab,
  with its own key pair, its own dandelion-mesh node and its own copy of the mental poker
  protocol. It takes part in shuffling like everyone else and receives only its own hole cards,
  so it never sees anything a human in its seat would not. Bots join through an in-memory
  dandelion-mesh `Transport`; remote humans keep using PeerJS/WebRTC.

### Fault Tolerance

Thanks to [dandelion-mesh](https://github.com/predatorray/dandelion-mesh)'s built-in Raft consensus and
automatic reconnection, the game is resilient to transient network failures.
If a peer temporarily disconnects (e.g., due to a page refresh or brief network interruption),
they can rejoin and the game state will be recovered through Raft log replay.

## Limitations

### Bots live in the host's tab

Bots run in the host's browser tab. If the host closes or refreshes the tab, its bots leave the
table (human players still recover from a refresh through Raft log replay).

### Performance

The game uses SRA, a variant of RSA, as the commutative encryption algorithm.
This encryption and decryption process can be CPU-intensive, particularly with large key sizes
(e.g., greater than 128 bits).

Since these cryptographic operations are run in the browser using JavaScript,
performance may be slower compared to native applications.
Additionally, the ciphertext size increases exponentially with key size,
potentially causing network latency during deck shuffling if the key length is too large.

## Development

```sh
npm install

npm run dev          # Vite dev server
npm test             # unit + headless game tests (vitest)
npm run typecheck
npm run build        # production build in dist/

# end-to-end tests (Playwright, Chromium)
npx playwright install chromium
npm run e2e
```

Layout:

| Path | What |
|------|------|
| `src/lib` | The game protocol: `GameRoom` (on dandelion-mesh), `MentalPokerGameRoom` (mental poker), `TexasHoldemGameRoom` (rules), `ChatRoom` |
| `src/net` | Peers: `createPeer` (mesh + protocol stack), in-memory `LocalTransport`, `HybridTransport` (PeerJS + local), `GameSession` (the tab: human + bots) |
| `src/table` | `TableTracker` (protocol events → table snapshot, per peer) and legal actions |
| `src/agents` | Bot brains (LanguageModel, OpenAI, Anthropic, rule bot) and `BotController` |
| `src/ui` | React + MUI interface |

The headless tests in `src/net` and `src/agents` play complete hands between several peers over
the in-memory transport, running the real protocol (key generation, shuffling, dealing,
showdown) without a browser.

The e2e suite starts a **local PeerJS signaling server** (`scripts/local-peer-server.cjs`) and
points the app at it through the `VITE_PEERJS_*` variables (see `playwright.config.ts`), so tests
do not depend on the public `0.peerjs.com` broker. Production builds keep the PeerJS cloud
defaults, plus TURN servers when `VITE_METERED_API_KEY` is set at build time.
`node scripts/screenshots.mjs` regenerates the screenshots in `docs/screenshots` from a running
dev server.

## Support & Bug Report

If you find any bugs or have suggestions, please feel free to [open an issue](https://github.com/predatorray/mental-texas-holdem/issues/new).

## License

This project is licensed under the [MIT License](LICENSE).
