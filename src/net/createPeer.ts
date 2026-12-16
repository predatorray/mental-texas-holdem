import { DandelionMesh, InMemoryRaftLog, type DandelionMeshOptions, type Transport } from 'dandelion-mesh';
import GameRoom from '../lib/GameRoom';
import MentalPokerGameRoom, { type MentalPokerEvent } from '../lib/MentalPokerGameRoom';
import { TexasHoldemGameRoom, type TexasHoldemTableEvent } from '../lib/texas-holdem/TexasHoldemGameRoom';
import ChatRoom, { type ChatRoomEvent } from '../lib/ChatRoom';
import { MODULUS_LENGTH, type Identity } from './identity';

export type AllEvents = MentalPokerEvent | ChatRoomEvent | TexasHoldemTableEvent;

/** One participant of a game: the unchanged protocol stack on top of a dandelion mesh. */
export interface PeerStack {
  peerId: string;
  /** The peer this one bootstrapped from (undefined for the game founder). */
  hostId?: string;
  mesh: DandelionMesh<AllEvents>;
  gameRoom: GameRoom<AllEvents>;
  holdem: TexasHoldemGameRoom;
  chat: ChatRoom;
  close(): void;
}

export interface CreatePeerOptions {
  identity: Identity;
  transport: Transport;
  /** Peer id of the game host to join; omit to found a new game. */
  hostId?: string;
  /** Extra peers to dial (e.g. known peers after a refresh). */
  bootstrapPeers?: string[];
  raftLog?: DandelionMeshOptions['raftLog'];
  /**
   * Raft leader heartbeat (ms). Followers learn that an entry is committed on the next
   * heartbeat, so this bounds the latency of every protocol step. dandelion-mesh's default
   * is 400 ms; the game uses a shorter one.
   */
  heartbeatIntervalMs?: number;
}

export const DEFAULT_HEARTBEAT_MS = 100;

export function createPeer(opts: CreatePeerOptions): PeerStack {
  const bootstrapPeers = opts.bootstrapPeers ?? (opts.hostId ? [opts.hostId] : []);
  const mesh = new DandelionMesh<AllEvents>(opts.transport, {
    bootstrapPeers,
    modulusLength: MODULUS_LENGTH,
    cryptoKeyBundle: opts.identity.bundle,
    raftLog: opts.raftLog ?? new InMemoryRaftLog(),
    raft: { heartbeatInterval: opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS },
  });
  const gameRoom = new GameRoom<AllEvents>(mesh, { hostId: opts.hostId });
  const holdem = new TexasHoldemGameRoom(gameRoom, new MentalPokerGameRoom(gameRoom));
  const chat = new ChatRoom(gameRoom);
  let closed = false;
  return {
    peerId: opts.identity.peerId,
    hostId: opts.hostId,
    mesh,
    gameRoom,
    holdem,
    chat,
    close() {
      if (closed) return;
      closed = true;
      holdem.close();
      gameRoom.close();
    },
  };
}
