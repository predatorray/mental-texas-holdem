import { Box, Typography } from '@mui/material';
import { useEffect, useRef } from 'react';
import { colorOf, useNameOf, useSession, useSessionState, useTable } from './hooks';
import { providerLabel } from '../agents/factory';
import type { LogEntry } from '../table/TableTracker';

export function Leaderboard() {
  const t = useTable();
  const st = useSessionState();
  const session = useSession();
  const nameOf = useNameOf();
  const ids = Array.from(new Set([...t.players, ...Object.keys(t.stacks)]));
  const rows = ids
    .map((id) => ({ id, stack: t.stacks[id] ?? 0, net: (t.stacks[id] ?? 0) - (t.borrowed[id] ?? 0), bot: st.bots.find((b) => b.id === id) }))
    .sort((a, b) => b.net - a.net || b.stack - a.stack);
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  return (
    <Box data-testid="leaderboard">
      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1, mb: 0.75 }}>
        LEADERBOARD <Box component="span" sx={{ fontWeight: 400, letterSpacing: 0 }}>· {t.handsPlayed} hands</Box>
      </Typography>
      {rows.map((r, i) => (
        <Box key={r.id} sx={{ mb: 0.75 }} data-testid="leaderboard-row">
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <Typography sx={{ width: 20, color: '#90a4ae', fontSize: 14, fontWeight: 700 }}>{i + 1}</Typography>
            <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: colorOf(r.id), flexShrink: 0 }} />
            <Typography noWrap sx={{ flex: 1, fontWeight: 600, fontSize: 14.5 }}>
              {nameOf(r.id)}
              {r.id === session.myId ? ' (you)' : ''}
              {r.bot && (
                <Typography component="span" sx={{ color: '#78909c', fontSize: 12 }}>
                  {' '}
                  · {providerLabel(r.bot.config)}
                </Typography>
              )}
            </Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 14, fontVariantNumeric: 'tabular-nums', color: r.net > 0 ? '#a5d6a7' : r.net < 0 ? '#ef9a9a' : '#cfd8dc', minWidth: 48, textAlign: 'right' }}>
              {r.net > 0 ? '+' : ''}
              {r.net}
            </Typography>
          </Box>
          <Box sx={{ ml: '28px', height: 4, bgcolor: 'rgba(255,255,255,.08)', borderRadius: 2, overflow: 'hidden', display: 'flex', justifyContent: r.net >= 0 ? 'flex-start' : 'flex-end' }}>
            <Box sx={{ width: `${(Math.abs(r.net) / maxAbs) * 100}%`, height: '100%', bgcolor: r.net >= 0 ? colorOf(r.id) : '#e57373', transition: 'width .5s' }} />
          </Box>
          <Typography sx={{ ml: '28px', fontSize: 11, color: '#78909c' }}>
            stack {r.stack} · rebuys {t.borrowed[r.id] ?? 0}
            {r.bot?.note.errors ? ` · ${r.bot.note.errors} err` : ''}
            {r.bot?.note.lastDecisionMs ? ` · ${(r.bot.note.lastDecisionMs / 1000).toFixed(1)}s/act` : ''}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

const KIND_COLOR: Record<LogEntry['kind'], string> = {
  info: '#90a4ae',
  action: '#eceff1',
  street: '#81c784',
  win: '#ffd54f',
};

export function ActionLog() {
  const t = useTable();
  const ref = useRef<HTMLDivElement>(null);
  const items = t.log.slice(-80);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [t.log.length]);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1, mb: 0.75 }}>ACTION LOG</Typography>
      <Box ref={ref} data-testid="action-log" sx={{ overflowY: 'auto', flex: 1, pr: 0.5, scrollbarWidth: 'thin' }}>
        {items.map((e) => (
          <Box key={e.id} sx={{ mb: 0.4, borderLeft: e.playerId ? `3px solid ${colorOf(e.playerId)}` : '3px solid transparent', pl: 0.75 }}>
            <Typography sx={{ fontSize: 13, color: KIND_COLOR[e.kind], fontWeight: e.kind === 'street' || e.kind === 'win' ? 700 : 400 }}>{e.text}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
