# UI rewrite (agent-holdem style) + AI bots — Plan & Status

> **Resuming after an interruption?** Read this file top to bottom, then continue with the
> first phase whose status is not `DONE`. Update the status markers and the session log at
> the bottom whenever a step finishes. This file is the single source of truth for progress.
> Branch: `claude/peaceful-bohr-ew6vj7` (both repos). Reference UI: `../agent-holdem` (read-only).

Status legend: `TODO` · `WIP` · `DONE` · `BLOCKED (reason)`

## 1. Goal

Rewrite the mental-texas-holdem UI from scratch in the look of agent-holdem (dark MUI theme,
oval felt table, CSS cards, chip stacks, leaderboard, action log), and add AI bots so a game
can be **local only** (you + bots) or **mixed** (remote humans over WebRTC + bots).

Hard constraints (from the user):
- The mental poker protocol (`MentalPokerGameRoom`), the toolkit (`mental-poker-toolkit`) and
  the network stack (`peerjs` + `dandelion-mesh`) stay **unchanged**. Remote play stays
  serverless over WebRTC (PeerJS is only used for signaling).
- Old UX compatibility is not required; npm deps can change (CRA → Vite + vitest).
- Bots: browser built-in `LanguageModel` (Prompt API) by default; external agents with API
  key (OpenAI-compatible, Anthropic) optional, ported from agent-holdem. Plus a rule-based
  fallback bot (needed when `LanguageModel` is unavailable, e.g. CI).
- Old e2e tests are only a high-level coverage reference.
- Finish with a PR that has screenshots.

## 2. Architecture

```
src/
  lib/            UNCHANGED protocol layer, copied verbatim from the old app (+ its unit tests,
                  run by vitest with a `jest` → `vi` shim):
                  GameRoom, MentalPokerGameRoom, texas-holdem/TexasHoldemGameRoom, ChatRoom,
                  rules, utils, Deferred, LifecycleManager, types
  net/
    LocalTransport.ts   In-memory dandelion-mesh `Transport` + `LocalHub` (same-tab peers)
    HybridTransport.ts  PeerJSTransport for remote peers + LocalTransport for in-tab bots
    identity.ts         RSA key bundle + peerId derivation (sessionStorage for the human)
    createPeer.ts       Builds a full peer stack: DandelionMesh → GameRoom →
                        MentalPokerGameRoom → TexasHoldemGameRoom + ChatRoom
    session.ts          App session: the human peer (hybrid transport) + bot peers (local)
  table/
    TableTracker.ts     Pure, framework-free reducer: TexasHoldemGameRoom/ChatRoom events →
                        immutable TableSnapshot (players, stacks, bets, board, holes, turn,
                        pot, log, winners). Used by the UI *and* by every bot.
    legal.ts            Legal actions for the player to act (check/call/raise/all-in amounts)
  agents/         Ported from agent-holdem: types, prompts, parse, tools, localModel,
                  localAvailability, openai, anthropic, rule bot (+ cards/evaluator/equity),
                  view.ts (PlayerView from a TableSnapshot), BotController (drives one bot peer)
  ui/             App, Lobby (name, invite link, players, add-bot dialog, settings, chat),
                  TablePage (scaled 1600×900 canvas), Table, Seat, PlayingCard, ChipStack,
                  ActionBar (fold/check/call/raise slider/all-in), Sidebar (leaderboard,
                  action log, chat), theme
```

Key decisions:
- **Bots are real peers.** Each bot owns its own key bundle, DandelionMesh, GameRoom,
  MentalPokerGameRoom and TexasHoldemGameRoom. It takes part in the mental poker protocol
  (it may be Alice/Bob), receives its hole cards via encrypted private messages, and so never
  sees hidden information — by construction, not by convention.
- **Bots connect over an in-memory transport** to the human's peer in the same tab; the human's
  peer uses a `HybridTransport` (PeerJS for remote humans, local for bots). Topology stays the
  existing star (host = hub), so a local-only game needs no network at all, and a mixed game is
  the old WebRTC game plus extra peers on the host.
- Only the host adds bots and starts hands (host sees all members). Optional auto-deal of the
  next hand.
- Game rules are those of the unchanged `TexasHoldemGameRoom` (SB 1 / BB 2, rebuy when broke,
  no min-raise enforcement); `legal.ts` mirrors them for the action bar and bots.
- API keys stay in the browser (localStorage only if the user ticks "remember").

## 3. Phases

| # | Phase | Status |
|---|-------|--------|
| 0 | Explore both repos, write this plan | DONE |
| 1 | Scaffold: Vite + React 19 + MUI + vitest; remove CRA files and old UI; copy protocol layer unchanged; old lib unit tests pass under vitest | DONE |
| 2 | Networking: LocalTransport/LocalHub, HybridTransport, identity, createPeer, session; vitest test: 1 human + 2 bots play a full hand headless over LocalTransport | DONE |
| 3 | TableTracker + legal actions (+ unit tests driven by real protocol events) | DONE |
| 4 | Agents ported (rule bot, LanguageModel, OpenAI, Anthropic) + BotController; headless test: bots-only game plays several hands | DONE |
| 5 | UI: theme, Lobby, add-bot dialog, TablePage/Table/Seat/cards/chips, ActionBar, Sidebar (leaderboard, log, chat), results; responsive scale | DONE |
| 6 | E2E (Playwright, local PeerJS server): lobby, chat, 2 humans join + play, human vs bots local game, mixed game, refresh-recovery smoke, mobile viewport | DONE (10 specs, chromium) |
| 7 | README, workflows (ci, playwright, publish for Vite `dist/`), screenshots | DONE |
| 8 | Commit, push, open PR with screenshots | DONE — PR #36 |

### Phase checklists

Phase 1
- [ ] package.json (vite, react 19, @mui/material, peerjs, dandelion-mesh, mental-poker-toolkit, phe, eventemitter3, openai, @anthropic-ai/sdk; dev: vitest, playwright 1.63.0, peer, typescript)
- [ ] index.html, vite.config.ts (base `./`, /peerjs dev proxy for e2e), tsconfig
- [ ] src/lib copied unchanged; tests run with vitest

Phase 6 coverage map (from the old e2e suite, high level)
- lobby visible / host alone / chat → lobby.spec
- start disabled with 1 player, enabled with 2; both players listed; names propagate → multiplayer.spec
- check/call game, fold preflop, fold on flop, raise & call, all-in → multiplayer.spec + game.spec (headless vitest covers rule edge cases)
- page refresh recovery → refresh.spec (smoke: guest refresh mid-hand keeps playing)
- mobile viewport → mobile.spec
- NEW: human vs bots local game; mixed game (2 humans + bot)

## 4. Session log

- S1: explored repos; chose in-tab bot peers over in-memory transport; wrote plan.
- S1: phases 1-4 done. Notes: src/lib kept verbatim except utils.ts trimmed to `combination` (the
  dropped helpers were only used by the removed UI). Raft heartbeat set to 100 ms via the mesh's
  own `raft` option (followers learn commits on heartbeats; 400 ms default made a hand ~30 s).
  `npx vitest run` = 60 tests; `npx tsc -p .` clean.
- S1: phases 5-6 done. Findings:
  * Raft churn when several peers join while the host is still electing itself → bots now join
    one at a time after the leader is known (`net/waitForLeader.ts`).
  * Pre-existing engine bug in TexasHoldemGameRoom: at showdown it revealed and ranked *folded*
    players too, so a folded player could win part of the pot. Fixed in a separate commit at the
    user's request (S2): only non-folded players are shown down and ranked; regression test
    "folded hands are neither revealed nor ranked at showdown". MentalPokerGameRoom untouched.
    UI derives winners from actual payouts (still correct with side pots).
  * Phase 7: README, workflows (ci: typecheck+test+build; playwright; coverage via vitest v8;
    publish uses VITE_METERED_API_KEY + dist/), screenshots in docs/screenshots (scripts/screenshots.mjs).
  * Dev check: `node scripts/local-peer-server.cjs` + `VITE_PEERJS_HOST=127.0.0.1 VITE_PEERJS_PORT=5173
    VITE_PEERJS_PATH=/ npx vite --port 5173`; `npx playwright test` reuses them.

- S1: PR opened: https://github.com/predatorray/mental-texas-holdem/pull/36
- S2: fixed the showdown bug in TexasHoldemGameRoom (own commit), PR description updated. 72 unit / 10 e2e pass.
