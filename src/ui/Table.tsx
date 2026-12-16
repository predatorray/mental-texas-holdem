import { Box, Typography } from '@mui/material';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import { useEffect, useState } from 'react';
import { PlayingCard } from './PlayingCard';
import { ChipStack } from './ChipStack';
import { FELT } from './theme';
import { colorOf, useNameOf, useSession, useSessionState, useTable } from './hooks';
import { positionLabels } from '../agents/view';
import { providerLabel } from '../agents/factory';
import type { TableSnapshot } from '../table/TableTracker';
import type { BotEntry } from '../net/session';

export const TABLE_W = 1180;
export const TABLE_H = 760;
const CX = TABLE_W / 2;
const CY = 360;
const SEAT_RX = 465;
const SEAT_RY = 290;

function seatPos(i: number, n: number) {
  // Seat 0 (you) at the bottom centre, then clockwise.
  const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { x: CX + SEAT_RX * Math.cos(a), y: CY + SEAT_RY * Math.sin(a) };
}

/**
 * Stable seating: the protocol rotates the player list every hand ([SB, BB, …, BTN]); undo the
 * rotation to get the join order, then rotate so that this player sits at the bottom.
 */
export function seatingOrder(t: TableSnapshot, me: string): string[] {
  const base = t.players.length ? t.players : t.members;
  const n = base.length;
  let order = base;
  if (t.players.length && t.round) {
    const shift = (t.round - 1) % n;
    order = [...base.slice(n - shift), ...base.slice(0, n - shift)];
  }
  const i = order.indexOf(me);
  return i > 0 ? [...order.slice(i), ...order.slice(0, i)] : order;
}

export function Table() {
  const session = useSession();
  const t = useTable();
  const st = useSessionState();
  const me = session.myId;
  const seats = seatingOrder(t, me);
  const n = seats.length;
  const result = t.result;
  const winners = new Set(result?.winners ?? []);
  const winningCards = new Set(result?.winningCards ?? []);
  const positions = positionLabels(t.players.length);
  const buttonId = t.players.length === 2 ? t.players[0] : t.players[t.players.length - 1];
  const collected = Object.values(t.committed).reduce((a, b) => a + b, 0) - Object.values(t.streetBets).reduce((a, b) => a + b, 0);
  const paid = result ? Object.values(result.payouts).reduce((a, b) => a + b, 0) : 0;

  return (
    <Box sx={{ position: 'relative', width: TABLE_W, height: TABLE_H }} data-testid="poker-table">
      <Box
        sx={{
          position: 'absolute', left: CX - 430, top: CY - 250, width: 860, height: 500, borderRadius: '250px',
          background: `linear-gradient(180deg, ${FELT.rimHighlight}, ${FELT.rim})`,
          boxShadow: '0 20px 50px rgba(0,0,0,.6), inset 0 2px 0 rgba(255,255,255,.08)',
        }}
      />
      <Box
        sx={{
          position: 'absolute', left: CX - 405, top: CY - 225, width: 810, height: 450, borderRadius: '225px',
          background: `radial-gradient(ellipse at center, ${FELT.felt} 0%, ${FELT.feltDark} 100%)`,
          boxShadow: 'inset 0 0 40px rgba(0,0,0,.5)', border: `2px solid ${FELT.line}`,
        }}
      />
      <Typography sx={{ position: 'absolute', left: CX, top: CY - 150, transform: 'translateX(-50%)', color: 'rgba(255,255,255,.08)', fontWeight: 800, fontSize: 30, letterSpacing: 6, userSelect: 'none' }}>
        MENTAL HOLD'EM
      </Typography>

      {/* Centre: pot + board */}
      <Box sx={{ position: 'absolute', left: CX, top: CY + 10, transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
        <Box sx={{ height: 34, display: 'flex', justifyContent: 'center', alignItems: 'center', mb: 1 }}>
          {(t.pot > 0 || paid > 0) && (
            <Box data-testid="pot" sx={{ display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'rgba(0,0,0,.35)', px: 1.5, py: 0.25, borderRadius: 4 }}>
              {!result && collected > 0 && <ChipStack amount={collected} size={18} label={false} />}
              <Typography sx={{ color: '#eceff1', fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {result ? `Won ${(paid || t.pot).toLocaleString()}` : `Pot ${t.pot.toLocaleString()}`}
              </Typography>
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', minHeight: 90 }} data-testid="board">
          {[0, 1, 2, 3, 4].map((i) =>
            t.board[i] ? (
              <PlayingCard key={t.board[i]} card={t.board[i]} size={64} highlight={winningCards.has(t.board[i])} />
            ) : (
              <Box key={'e' + i} sx={{ width: 64, height: 90, borderRadius: '6px', border: `2px dashed ${FELT.line}` }} />
            ),
          )}
        </Box>
        <Box sx={{ height: 30, mt: 1 }}>
          <CentreMessage />
        </Box>
      </Box>

      {seats.map((id, i) => {
        const pos = seatPos(i, n);
        const bx = pos.x + (CX - pos.x) * 0.42;
        const by = pos.y + (CY - pos.y) * 0.42;
        const bet = t.streetBets[id] ?? 0;
        const idx = t.players.indexOf(id);
        return (
          <Box key={id}>
            {bet > 0 && !result && (
              <Box sx={{ position: 'absolute', left: bx, top: by, transform: 'translate(-50%, -50%)' }} data-testid={`bet-${i}`}>
                <ChipStack amount={bet} size={20} />
              </Box>
            )}
            <Seat
              id={id}
              index={i}
              x={pos.x}
              y={pos.y}
              position={idx >= 0 ? positions[idx] : undefined}
              isButton={id === buttonId && idx >= 0}
              bot={st.bots.find((b) => b.id === id)}
              winner={winners.has(id)}
              winningCards={winningCards}
            />
          </Box>
        );
      })}
    </Box>
  );
}

function CentreMessage() {
  const t = useTable();
  const st = useSessionState();
  const nameOf = useNameOf();
  const r = t.result;
  let text: string | null = null;
  if (r) {
    const paid = [...r.winners].sort((a, b) => (r.payouts[b] ?? 0) - (r.payouts[a] ?? 0));
    if (r.how === 'LastOneWins') text = `${nameOf(r.winners[0])} wins — everyone else folded`;
    else if (paid.length)
      text = paid
        .slice(0, 3)
        .map((w) => `${nameOf(w)} wins ${r.payouts[w]}${r.handNames[w] ? ` (${r.handNames[w]})` : ''}`)
        .join(' · ');
    else text = 'Showdown';
  } else if (st.dealing) text = 'Shuffling the deck…';
  else if (t.stage === 'preflop' && Object.keys(t.holes).length === 0) text = 'Dealing…';
  if (!text) return null;
  return (
    <Typography data-testid="centre-message" sx={{ color: '#ffe082', fontWeight: 700, fontSize: 18, textShadow: '0 1px 2px #000' }}>
      {text}
    </Typography>
  );
}

interface SeatProps {
  id: string;
  index: number;
  x: number;
  y: number;
  position?: string;
  isButton: boolean;
  bot?: BotEntry;
  winner: boolean;
  winningCards: Set<string>;
}

function Seat({ id, index, x, y, position, isButton, bot, winner, winningCards }: SeatProps) {
  const session = useSession();
  const t = useTable();
  const nameOf = useNameOf();
  const me = id === session.myId;
  const inHand = t.players.includes(id);
  const folded = t.folded.includes(id);
  const allIn = t.allIn.includes(id);
  const thinking = t.turn?.player === id && !t.result;
  const color = colorOf(id);
  const stack = t.stacks[id];
  const hole = t.holes[id];
  const elapsed = useElapsed(thinking);
  const last = t.lastAction[id];
  const handName = t.result?.handNames[id];
  const reasoning = bot?.note.reasoning;
  const net = stack !== undefined ? stack - (t.borrowed[id] ?? 0) : undefined;
  return (
    <Box
      data-testid={me ? 'my-seat' : `seat-${index}`}
      sx={{ position: 'absolute', left: x, top: y, transform: 'translate(-50%, -50%)', width: 220, textAlign: 'center' }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 0.5, height: me ? 84 : 66, mb: -1.5, position: 'relative', zIndex: 0 }} data-testid={me ? 'my-hole' : undefined}>
        {inHand &&
          (hole
            ? hole.map((c) => <PlayingCard key={c} card={c} size={me ? 60 : 47} dim={folded} highlight={winner && winningCards.has(c)} />)
            : !folded && [0, 1].map((k) => <PlayingCard key={k} faceDown size={me ? 60 : 47} />))}
      </Box>
      <Box
        sx={{
          position: 'relative', zIndex: 1,
          bgcolor: 'rgba(13,17,23,.92)',
          border: `2px solid ${winner ? '#ffca28' : thinking ? color : me ? 'rgba(129,199,132,.6)' : 'rgba(255,255,255,.15)'}`,
          borderRadius: 2, px: 1.25, py: 0.6,
          opacity: folded || !inHand ? 0.6 : 1,
          boxShadow: thinking ? `0 0 18px 3px ${color}` : winner ? '0 0 18px 3px #ffca28' : '0 4px 10px rgba(0,0,0,.5)',
          transition: 'box-shadow .3s, border-color .3s, opacity .3s',
          animation: thinking ? 'pulse 1.2s ease-in-out infinite' : 'none',
          '@keyframes pulse': { '50%': { boxShadow: `0 0 6px 1px ${color}` } },
        }}
      >
        {isButton && (
          <Box
            data-testid="dealer-button"
            sx={{
              position: 'absolute', right: -13, top: -13, width: 26, height: 26, borderRadius: '50%', bgcolor: '#fafafa', color: '#111',
              fontWeight: 800, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 2px 4px rgba(0,0,0,.6)', border: '2px solid #bdbdbd',
            }}
          >
            D
          </Box>
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
          {bot && <SmartToyIcon sx={{ fontSize: 15, color: '#90a4ae' }} />}
          <Typography noWrap sx={{ fontWeight: 700, fontSize: 16, flex: 1, textAlign: 'left' }} data-testid="seat-name">
            {nameOf(id)}
            {me ? ' (you)' : ''}
          </Typography>
          {position && (
            <Typography sx={{ fontSize: 11, fontWeight: 700, px: 0.6, borderRadius: 1, bgcolor: 'rgba(255,255,255,.12)', color: '#cfd8dc' }}>{position}</Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
          <Typography noWrap sx={{ fontSize: 11.5, color: '#90a4ae', textAlign: 'left', minWidth: 0 }} title={bot ? providerLabel(bot.config) : undefined}>
            {bot ? (bot.note.fallback ? 'rule bot (fallback)' : providerLabel(bot.config)) : net !== undefined ? `net ${net >= 0 ? '+' : ''}${net}` : 'human'}
          </Typography>
          <Typography sx={{ fontWeight: 700, fontSize: 15, color: '#a5d6a7', fontVariantNumeric: 'tabular-nums' }} data-testid="seat-stack">
            {allIn && !folded && !t.result ? 'ALL-IN' : stack !== undefined ? stack.toLocaleString() : '–'}
          </Typography>
        </Box>
      </Box>
      <Box sx={{ height: 40, mt: 0.5 }}>
        {thinking ? (
          <Typography sx={{ fontSize: 13, color, fontStyle: 'italic' }}>
            {me ? 'your turn' : 'thinking…'} {elapsed}s
          </Typography>
        ) : handName ? (
          <Typography sx={{ fontSize: 13, color: winner ? '#ffe082' : '#cfd8dc', fontWeight: 600 }}>{handName}</Typography>
        ) : last ? (
          <Box>
            <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#eceff1', textTransform: 'uppercase', letterSpacing: 0.5 }} data-testid="seat-action">
              {last}
            </Typography>
            {reasoning && (
              <Typography
                sx={{ fontSize: 11.5, color: '#b0bec5', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                title={reasoning}
              >
                “{reasoning}”
              </Typography>
            )}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

function useElapsed(active: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!active) {
      setS(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => setS(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(timer);
  }, [active]);
  return s;
}
