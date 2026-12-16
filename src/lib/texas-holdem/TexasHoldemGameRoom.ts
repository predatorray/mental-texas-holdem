import {GameEvent, GameRoomEvents, GameRoomStatus} from "../GameRoom";
import {
  MentalPokerGameRoomEvents,
  MentalPokerRoundSettings
} from "../MentalPokerGameRoom";
import EventEmitter from "eventemitter3";
import LifecycleManager from "../LifecycleManager";
import {EventListener} from "../types";
import {Board, CARDS, evaluateStandardCards, Flop, Hole, River, Turn} from "../rules";
import Deferred from "../Deferred";
import {StandardCard} from "mental-poker-toolkit";
import {handRank} from "phe";

export interface LastOneWins {
  how: 'LastOneWins',
  round: number,
  winner: string,
}

export interface ShowdownResult {
  how: 'Showdown',
  round: number,
  showdown: Array<{
    strength: number;
    handValue: number;
    players: string[];
  }>;
}

export type WinningResult =
  | LastOneWins
  | ShowdownResult;

export interface TexasHoldemGameRoomEvents {
  connected: (peerId: string) => void;
  status: (status: GameRoomStatus) => void;
  members: (members: string[]) => void;
  shuffled: () => void;

  players: (round: number, players: string[]) => void;
  board: (round: number, board: Board) => void;
  hole: (round: number, whose: string, hole: Hole) => void;
  bet: (round: number, amount: number, who: string, allin: boolean) => void;
  fold: (round: number, who: string) => void;
  pot: (round: number, amount: number) => void;

  whoseTurn: (round: number, whose: string | null, actionMeta?: {callAmount: number}) => void;
  allSet: (round: number) => void;
  fund: (fund: number, previousFund: number | undefined, whose: string, borrowed?: boolean) => void;
  winner: (result: WinningResult) => void;
}

export interface GameRoomLike<T> {
  peerIdAsync: Promise<string>;
  listener: EventListener<GameRoomEvents<GameEvent<T>>>;
  emitEvent: (e: GameEvent<T>) => Promise<void>;
}

export interface MentalPokerGameRoomLike {
  listener: EventListener<MentalPokerGameRoomEvents>;
  members: string[];
  startNewRound: (settings: MentalPokerRoundSettings) => Promise<number>;
  showCard: (round: number, cardOffset: number) => Promise<void>;
  dealCard: (round: number, cardOffset: number, recipient: string) => Promise<void>;
}

export interface TexasHoldemRoundSettings {
  bits?: number;
  initialFundAmount: number;
}

enum Stage {
  PRE_FLOP = 0,
  FLOP = 1,
  TURN = 2,
  RIVER = 3,
}

export interface NewRoundEvent {
  type: 'newRound';
  round: number;
  players: string[];
  settings: TexasHoldemRoundSettings;
}

export interface BetEvent {
  type: 'action/bet';
  round: number;
  amount: number;
}

export interface FoldEvent {
  type: 'action/fold';
  round: number;
}

export type TexasHoldemTableEvent =
  | NewRoundEvent
  | BetEvent
  | FoldEvent;

class TexasHoldemRound {
  playersOrdered: Deferred<string[]> = new Deferred();
  initialFunds: Deferred<Map<string, number>> = new Deferred();
  knownCards: Array<Deferred<StandardCard>> = new Array(CARDS).fill({}).map(() => new Deferred());

  pot: Map<string, number> = new Map();
  calledPlayers: Set<string> = new Set();
  foldPlayers: Set<string> = new Set();
  allInPlayers: Set<string> = new Set();

  stage: Stage = Stage.PRE_FLOP;
  result?: WinningResult = undefined;
  /** Players still in the hand when the betting ends in a showdown (folded players excluded). */
  showdownPlayers: Deferred<string[]> = new Deferred();
}

export class TexasHoldemGameRoom {
  private readonly gameRoom: GameRoomLike<TexasHoldemTableEvent>;
  private readonly mentalPokerGameRoom: MentalPokerGameRoomLike;
  private readonly emitter = new EventEmitter<TexasHoldemGameRoomEvents>();

  private readonly lcm = new LifecycleManager();

  private round: number = 0;
  private dataByRounds: Map<number, TexasHoldemRound> = new Map();

  private funds: Map<string, number> = new Map();

  // During replay, Raft's applyCommitted fires all events synchronously via
  // EventEmitter.  Async handlers (handleBetEvent, handleFoldEvent) modify
  // shared state (calledPlayers) synchronously but defer continueUnlessAllSet
  // to microtasks.  Without serialization, every bet's synchronous part runs
  // before any continueUnlessAllSet, corrupting the per-stage called tracking.
  // Chain replay events so each handler completes before the next starts.
  private replayChain: Promise<void> = Promise.resolve();

  constructor(
    gameRoom: GameRoomLike<TexasHoldemTableEvent | any>,
    mentalPokerGameRoom: MentalPokerGameRoomLike,
  ) {
    this.gameRoom = gameRoom;
    this.mentalPokerGameRoom = mentalPokerGameRoom;

    this.propagate('connected');
    this.propagate('status');
    this.propagate('members');
    this.propagate('shuffled');

    // mental poker event listeners
    mentalPokerGameRoom.listener.on('card', this.lcm.register(async (round, offset, card) => {
      const roundData = this.getOrCreateDataForRound(round);
      roundData.knownCards[offset].resolve(card);
    }, listener => mentalPokerGameRoom.listener.off('card', listener)));

    // texas holdem event listeners
    this.gameRoom.listener.on('event', this.lcm.register(({ data }, who, replay) => {
      const handle = () => {
        switch (data.type) {
          case 'newRound':
            return this.handleNewRoundEvent(data, !!replay);
          case 'action/bet':
            return this.handleBetEvent(data, who, !!replay);
          case 'action/fold':
            return this.handleFoldEvent(data, who, !!replay);
        }
      };

      if (replay) {
        this.replayChain = this.replayChain.then(handle);
      } else {
        handle();
      }
    }, listener => this.gameRoom.listener.off('event', listener)));
  }

  async startNewRound(settings: TexasHoldemRoundSettings) {
    const players: string[] = this.mentalPokerGameRoom.members;
    if (players.length < 2) {
      throw new Error('There should be at least 2 players to start a new round.');
    }

    const sbOffset = this.round % players.length;
    const playersOrdered = [
      ...players.slice(sbOffset),
      ...players.slice(0, sbOffset),
    ];
    const sb = playersOrdered[0];
    const bb = playersOrdered[1];

    this.round = await this.mentalPokerGameRoom.startNewRound({
      alice: sb,
      bob: bb,
      bits: settings?.bits,
    });

    // Wait for the deck protocol (encrypt/shuffle/finalize) to complete
    // before firing newRound. This ensures all protocol events are committed
    // to the Raft log, so a page refresh at any point after the game UI
    // appears can be fully replayed.
    await new Promise<void>(resolve => {
      const handler = () => {
        this.mentalPokerGameRoom.listener.off('shuffled', handler);
        resolve();
      };
      this.mentalPokerGameRoom.listener.on('shuffled', handler);
    });

    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'newRound',
        round: this.round,
        settings,
        players: playersOrdered,
      },
    });
  }

  async bet(round: number, amount: number) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'action/bet',
        round,
        amount,
      },
    });
  }

  async fold(round: number) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'action/fold',
        round,
      },
    });
  }

  get listener(): EventListener<TexasHoldemGameRoomEvents> {
    return this.emitter;
  }

  /**
   * Resolves with this client's peer id once connected. Lets UI hooks that
   * mount after the connection completed backfill the value they would
   * otherwise have missed from the one-shot 'connected' event.
   */
  get peerIdAsync(): Promise<string> {
    return this.gameRoom.peerIdAsync;
  }

  /** The current room members, for the same backfill purpose as peerIdAsync. */
  get members(): string[] {
    return this.mentalPokerGameRoom.members;
  }

  close() {
    this.lcm.close();
  }

  private propagate(eventName: (keyof (MentalPokerGameRoomEvents | TexasHoldemGameRoomEvents))) {
    this.mentalPokerGameRoom.listener.on(eventName, this.lcm.register((...args) => {
      this.emitter.emit(eventName, ...args);
    }, listener => this.mentalPokerGameRoom.listener.off(eventName, listener)));
  }

  private getOrCreateDataForRound(round: number): TexasHoldemRound {
    if (this.round < round) {
      this.round = round;
    }
    const existing = this.dataByRounds.get(round);
    if (existing) {
      return existing;
    }

    const roundData = new TexasHoldemRound();

    // bind events
    this.registerBoardEvents(round, roundData);

    // hole
    this.registerHoleEvents(round, roundData);

    // winner (for showdown)
    this.registerWinnerEvents(round, roundData);

    this.dataByRounds.set(round, roundData);
    return roundData;
  }

  private registerBoardEvents(round: number, roundData: TexasHoldemRound) {
    Promise.all(roundData.knownCards.slice(0, 3).map(d => d.promise)).then(flop => {
      roundData.stage = Stage.FLOP;
      this.emitter.emit('board', round, flop as Flop);
    });
    Promise.all(roundData.knownCards.slice(0, 4).map(d => d.promise)).then(turn => {
      roundData.stage = Stage.TURN;
      this.emitter.emit('board', round, turn as Turn);
    });
    Promise.all(roundData.knownCards.slice(0, 5).map(d => d.promise)).then(river => {
      roundData.stage = Stage.RIVER;
      this.emitter.emit('board', round, river as River);
    });
  }

  private registerHoleEvents(round: number, roundData: TexasHoldemRound) {
    for (let i = 5; (i + 1) < roundData.knownCards.length; i += 2) {
      Promise.all([
        roundData.knownCards[i].promise,
        roundData.knownCards[i + 1].promise,
        roundData.playersOrdered.promise,
      ]).then(([hole1, hole2, playersOrdered]) => {
        const hole: Hole = [hole1, hole2];
        const playerOffset = Math.floor((i - 5) / 2);
        if (playerOffset < playersOrdered.length) {
          this.emitter.emit('hole', round, playersOrdered[playerOffset], hole);
        }
      });
    }
  }

  private registerWinnerEvents(round: number, roundData: TexasHoldemRound) {
    Promise.all([
      roundData.playersOrdered.promise,
      roundData.showdownPlayers.promise,
    ]).then(([players, showdownPlayers]) => {
      // Only the players who did not fold are revealed and ranked: a folded hand stays secret
      // and cannot win any part of the pot.
      const contenderOffsets = players
        .map((player, offset) => ({player, offset}))
        .filter(({player}) => showdownPlayers.includes(player))
        .map(({offset}) => offset);
      const cardOffsets = [0, 1, 2, 3, 4, ...contenderOffsets.flatMap(o => [o * 2 + 5, o * 2 + 6])];
      Promise.all(cardOffsets.map(o => roundData.knownCards[o].promise)).then(knownCards => {
        const cards = new Map<number, StandardCard>(cardOffsets.map((o, i) => [o, knownCards[i]]));
        const strengthOfPlayers: Array<{
          player: string;
          handValue: number;
          strength: number;
        }> = [];
        const board = [0, 1, 2, 3, 4].map(o => cards.get(o)!);
        for (const playerOffset of contenderOffsets) {
          const hole = [
            cards.get(playerOffset * 2 + 5)!,
            cards.get(playerOffset * 2 + 6)!,
          ];
          const holeAndBoard = [...hole, ...board];
          const strength = evaluateStandardCards(holeAndBoard);
          const handValue = handRank(strength);
          const player = players[playerOffset];
          strengthOfPlayers.push({
            player,
            handValue,
            strength,
          });
        }

        const result: ShowdownResult['showdown'] = [];
        for (const s of strengthOfPlayers.sort((s1, s2) => s1.strength - s2.strength)) {
          const last = result.length > 0 ? result[result.length - 1] : null;
          if (last && last.strength === s.strength) {
            last.players.push(s.player);
          } else {
            result.push({
              players: [s.player],
              handValue: s.handValue,
              strength: s.strength,
            });
          }
        }

        this.emitter.emit('winner', {
          how: 'Showdown',
          round,
          showdown: result,
        });

        const awards = this.calculateAwards(roundData, result);
        for (let [winner, award] of Array.from(awards.entries())) {
          const newFundOfWinner = (this.funds.get(winner) ?? 0) + award;
          this.updateFundOfPlayer(winner, newFundOfWinner);
        }
      });
    });
  }

  private calculateAwards(roundData: TexasHoldemRound, showdownResult: ShowdownResult['showdown']) {
    const pot = new Map(roundData.pot);
    const amountsToBeUpdated = new Map<string, number>();
    for (let result of showdownResult) {
      const winners = result.players.sort((p1, p2) => (pot.get(p1) ?? 0) - (pot.get(p2) ?? 0));
      let amountUnallocated: number = 0;
      for (let winnerOffset = 0; winnerOffset < winners.length; ++winnerOffset) {
        let winner = winners[winnerOffset];
        const betPortion = pot.get(winner) ?? 0;

        for (let [p, betAmount] of Array.from(pot.entries())) {
          const wonAmount = Math.min(betPortion, betAmount);
          amountUnallocated += wonAmount;
          const remaining = betAmount - wonAmount;
          if (remaining === 0) {
            pot.delete(p);
          } else {
            pot.set(p, remaining);
          }
        }

        const wonPortion = Math.floor(amountUnallocated / (winners.length - winnerOffset));
        amountUnallocated -= wonPortion;
        console.log(`Player ${winner} won ${wonPortion}.`);
        amountsToBeUpdated.set(winner, (amountsToBeUpdated.get(winner) ?? 0) + wonPortion);
      }
    }
    // remaining
    for (let [p, remaining] of Array.from(pot.entries())) {
      amountsToBeUpdated.set(p, (amountsToBeUpdated.get(p) ?? 0) + remaining);
    }
    // remove zero amount
    for (let [p, amount] of Array.from(amountsToBeUpdated)) {
      if (amount === 0) {
        amountsToBeUpdated.delete(p);
      }
    }
    return amountsToBeUpdated;
  }

  private async handleNewRoundEvent(e: NewRoundEvent, replay: boolean) {
    for (let player of e.players) {
      const fund = this.funds.get(player);
      if (!fund || fund < 2) { // 1 BB (2 SB) at least
        this.updateFundOfPlayer(player, (fund ?? 0) + e.settings.initialFundAmount, true);
      }
    }

    const roundData = this.getOrCreateDataForRound(e.round);
    roundData.playersOrdered.resolve(e.players);
    this.emitter.emit('players', e.round, e.players);
    roundData.initialFunds.resolve(new Map(this.funds));

    if (!replay) {
      // [0] to [4] are the board cards, hole cards start from [5]
      for (let i = 0; i < e.players.length; ++i) {
        const holeOffsets = [
          i * 2 + 5,
          i * 2 + 6,
        ];

        await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[0], e.players[i]);
        await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[1], e.players[i]);
      }
    }

    // Process blind bets synchronously (no await) to avoid race conditions
    // during replay, where subsequent events can interleave with async microtasks
    // and overwrite the correct whoseTurn state.
    // handleBet with isSbBbFirstBet=true has no real async operations.
    this.handleBet(e.round, 1, e.players[0], true); // sb bets 1
    this.handleBet(e.round, 2, e.players[1], true); // bb bets 2

    const playerNextToBb = e.players[2 % e.players.length];
    this.emitter.emit('whoseTurn', e.round, playerNextToBb, {callAmount: e.players.length === 2 ? 1 : 2});
  }

  private async handleBetEvent(e: BetEvent, who: string, replay: boolean) {
    await this.handleBet(e.round, e.amount, who, false, replay);
  }

  private async handleBet(roundNo: number, raisedAmount: number, who: string, isSbBbFirstBet?: boolean, replay?: boolean) {
    if (raisedAmount < 0) { // FIXME must be N * BB
      console.warn(`Bet amount cannot be negative: ${raisedAmount}`);
      return;
    }

    const fund = this.funds.get(who) ?? 0;
    if (fund < raisedAmount) {
      console.warn(`Fund is insufficient: ${fund}`);
      return;
    }

    const round = this.getOrCreateDataForRound(roundNo);
    if (round.result) {
      console.warn(`Cannot bet since this round has ended.`);
      return;
    }
    const pot = round.pot;
    const currentBetAmount = pot.get(who) ?? 0;
    const leastTotalBetAmount = Array.from(pot.values()).reduce((a, b) => Math.max(a, b), 0);
    const totalBetAmount = currentBetAmount + raisedAmount;
    const allin = fund === raisedAmount;
    if (totalBetAmount < leastTotalBetAmount && !allin) { // if less but not all-in
      console.warn(`Cannot bet ${raisedAmount} addition to ${currentBetAmount} because the least bet amount is ${leastTotalBetAmount}.`);
      return;
    }

    if (!isSbBbFirstBet) {
      if (totalBetAmount === leastTotalBetAmount) {
        // call or check
        round.calledPlayers.add(who);
      } else {
        // raise
        round.calledPlayers.clear();
        round.calledPlayers.add(who);
      }
    }

    if (allin) {
      round.allInPlayers.add(who);
    }

    pot.set(who, totalBetAmount);
    this.updateFundOfPlayer(who, fund - raisedAmount);

    this.emitter.emit('bet', roundNo, raisedAmount, who, allin);
    const potTotalAmount = Array.from(round.pot.values()).reduce((a, b) => a + b, 0);
    this.emitter.emit('pot', roundNo, potTotalAmount);

    if (!isSbBbFirstBet) {
      await this.continueUnlessAllSet(roundNo, round, who, !!replay);
    }
  }

  private async handleFoldEvent(e: FoldEvent, who: string, replay: boolean) {
    const round = this.getOrCreateDataForRound(e.round);
    if (round.result) {
      return;
    }
    round.foldPlayers.add(who);
    this.emitter.emit('fold', e.round, who);

    const playersLeft = (await round.playersOrdered.promise).filter(p => !round.foldPlayers.has(p));
    if (playersLeft.length === 1) {
      // last one wins
      const winner = playersLeft[0];
      const result: LastOneWins = {
        how: 'LastOneWins',
        round: e.round,
        winner,
      };
      round.result = result;
      this.emitter.emit('winner', result);
      const totalPotAmount = Array.from(round.pot.values()).reduce((m1, m2) => m1 + m2, 0);
      const newFundOfWinner = (this.funds.get(winner) ?? 0) + totalPotAmount;
      this.updateFundOfPlayer(winner, newFundOfWinner);
    } else {
      await this.continueUnlessAllSet(e.round, round, who, replay);
    }
  }

  private updateFundOfPlayer(whose: string, amount: number, borrowed?: boolean) {
    const previousAmount = this.funds.get(whose);
    this.funds.set(whose, amount);
    this.emitter.emit('fund', amount, previousAmount, whose, borrowed);
  }

  private async continueUnlessAllSet(round: number, roundData: TexasHoldemRound, whosePreviousTurn: string, replay?: boolean) {
    const players = await roundData.playersOrdered.promise;

    const prevOffset = players.findIndex(p => p === whosePreviousTurn);
    const whoseTurnNext = [...players.slice(prevOffset + 1), ...players.slice(0, prevOffset)]
      .find(player =>
        !roundData.allInPlayers.has(player) &&
        !roundData.calledPlayers.has(player) &&
        !roundData.foldPlayers.has(player));

    if (!whoseTurnNext) {
      const everyOneElseIsAllinOrFolds = (players.length - roundData.allInPlayers.size - roundData.foldPlayers.size) <= 1;
      roundData.calledPlayers.clear();
      if (everyOneElseIsAllinOrFolds || roundData.stage === Stage.RIVER) {
        // The betting is over: whoever has not folded goes to showdown. Resolved on replay too,
        // so a refreshed peer still computes the winner.
        roundData.showdownPlayers.resolve(players.filter(p => !roundData.foldPlayers.has(p)));
      }
      this.emitter.emit('allSet', round);
      this.emitter.emit('whoseTurn', round, null);

      if (!replay) {
        const cardOffsetsToShow: number[] = (() => {
          switch (roundData.stage) {
            case Stage.PRE_FLOP:
              return everyOneElseIsAllinOrFolds ? [0, 1, 2, 3, 4] : [0, 1, 2];
            case Stage.FLOP:
              return everyOneElseIsAllinOrFolds ? [3, 4] : [3];
            case Stage.TURN:
              return [4];
            case Stage.RIVER:
              return [];
          }
        })();

        for (let cardOffset of cardOffsetsToShow) {
          await this.mentalPokerGameRoom.showCard(round, cardOffset);
        }

        if (everyOneElseIsAllinOrFolds || roundData.stage === Stage.RIVER) {
          await this.showdown(round, roundData);
        }
      }

      if (!everyOneElseIsAllinOrFolds && roundData.stage !== Stage.RIVER) {
        this.emitter.emit(
          'whoseTurn',
          round,
          players.find(player => !roundData.allInPlayers.has(player) && !roundData.foldPlayers.has(player)) || null,
          {callAmount: 0});
      }
    } else {
      const pot = roundData.pot;
      const currentBetAmount = pot.get(whoseTurnNext) ?? 0;
      const leastTotalBetAmount = Array.from(pot.values()).reduce((a, b) => Math.max(a, b), 0);
      const callAmount = leastTotalBetAmount - currentBetAmount;
      this.emitter.emit('whoseTurn', round, whoseTurnNext, {callAmount});
    }
  }

  private async showdown(round: number, roundData: TexasHoldemRound) {
    const players = await roundData.playersOrdered.promise;
    for (let i = 0; i < players.length; ++i) {
      if (roundData.foldPlayers.has(players[i])) {
        continue; // folded hands are never revealed
      }
      const holeOffsets = [
        i * 2 + 5,
        i * 2 + 6,
      ];
      await this.mentalPokerGameRoom.showCard(round, holeOffsets[0]);
      await this.mentalPokerGameRoom.showCard(round, holeOffsets[1]);
    }
  }
}
