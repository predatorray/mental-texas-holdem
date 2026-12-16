import { Box, Button, IconButton, Switch, Tooltip, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Table, TABLE_H, TABLE_W } from './Table';
import { ActionBar } from './ActionBar';
import { ActionLog, Leaderboard } from './Sidebar';
import { ChatPanel } from './Chat';
import { useSession, useSessionState, useTable } from './hooks';

const LANDSCAPE = { w: 1600, h: 900 };
const PORTRAIT = { w: 1000, h: 1780 };
const SIDEBAR_W = LANDSCAPE.w - TABLE_W - 20;
const PORTRAIT_TABLE_SCALE = PORTRAIT.w / TABLE_W;

/**
 * Fixed-size canvas scaled to fit the viewport (landscape on desktops, a stacked portrait
 * layout on phones), so the table looks the same everywhere.
 */
export function TablePage({ onOpenLobby }: { onOpenLobby: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setVp({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const portrait = vp.h > vp.w * 1.1;
  const canvas = portrait ? PORTRAIT : LANDSCAPE;
  const scale = Math.min(vp.w / canvas.w, vp.h / canvas.h) || 1;

  return (
    <Box ref={wrap} sx={{ position: 'fixed', inset: 0, bgcolor: '#0b0e13', overflow: 'hidden' }}>
      <Box
        data-testid="table-page"
        sx={{
          position: 'absolute', left: '50%', top: '50%', width: canvas.w, height: canvas.h,
          transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: 'center',
          background: 'radial-gradient(ellipse at 40% 45%, #1b2430 0%, #0b0e13 70%)',
        }}
      >
        <TopBar onOpenLobby={onOpenLobby} compact={portrait} />
        {portrait ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: canvas.h - 64 }}>
            <Box sx={{ width: canvas.w, height: TABLE_H * PORTRAIT_TABLE_SCALE, position: 'relative' }}>
              <Box sx={{ transform: `scale(${PORTRAIT_TABLE_SCALE})`, transformOrigin: 'top left' }}>
                <Table />
              </Box>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'center', minHeight: 84, px: 2, '& [data-testid=action-bar]': { flexWrap: 'wrap', justifyContent: 'center' } }}>
              <ActionBar />
            </Box>
            <Box sx={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, p: 2, minHeight: 0 }}>
              <Panel>
                <Leaderboard />
              </Panel>
              <Panel>
                <ActionLog />
              </Panel>
              <Panel sx={{ gridColumn: '1 / span 2' }}>
                <ChatPanel />
              </Panel>
            </Box>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', height: canvas.h - 64 }}>
            <Box sx={{ width: TABLE_W, position: 'relative' }}>
              <Table />
              <Box sx={{ position: 'absolute', left: 0, right: 0, bottom: 14, display: 'flex', justifyContent: 'center' }}>
                <ActionBar />
              </Box>
            </Box>
            <Box sx={{ width: SIDEBAR_W, display: 'flex', flexDirection: 'column', gap: 1.5, py: 2, pr: 2, minHeight: 0 }}>
              <Panel sx={{ maxHeight: 300, overflowY: 'auto' }}>
                <Leaderboard />
              </Panel>
              <Panel sx={{ flex: 1 }}>
                <ActionLog />
              </Panel>
              <Panel sx={{ height: 250 }}>
                <ChatPanel dense />
              </Panel>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function Panel({ children, sx }: { children: React.ReactNode; sx?: object }) {
  return (
    <Box sx={{ bgcolor: 'rgba(255,255,255,.03)', borderRadius: 2, p: 1.5, minHeight: 0, display: 'flex', flexDirection: 'column', ...sx }}>{children}</Box>
  );
}

function TopBar({ onOpenLobby, compact }: { onOpenLobby: () => void; compact: boolean }) {
  const session = useSession();
  const t = useTable();
  const st = useSessionState();
  const host = session.isHost;
  const countdown = useCountdown(st.nextDealAt);
  const seated = Array.from(new Set([...t.members, ...t.players])).length;
  return (
    <Box sx={{ height: 64, display: 'flex', alignItems: 'center', px: 3, gap: 2, borderBottom: '1px solid rgba(255,255,255,.06)' }}>
      <Tooltip title="Lobby: players, bots, invite link, settings">
        <IconButton onClick={onOpenLobby} size="small" data-testid="open-lobby" aria-label="Open lobby">
          <ArrowBackIcon />
        </IconButton>
      </Tooltip>
      <Typography sx={{ fontWeight: 800, fontSize: 22, letterSpacing: 0.5 }}>♠️ Mental Hold'em</Typography>
      <Box sx={{ flex: 1 }} />
      <Stat label="HAND" value={t.round ? `#${t.round}` : '–'} testId="hand-number" />
      <Stat label="BLINDS" value="1/2" />
      {!compact && <Stat label="PLAYERS" value={`${t.players.length || seated}`} />}
      {host && (
        <>
          {!compact && (
            <Tooltip title="Deal the next hand automatically">
              <Box sx={{ display: 'flex', alignItems: 'center', ml: 1 }}>
                <Typography sx={{ fontSize: 12, color: '#90a4ae' }}>Auto-deal</Typography>
                <Switch size="small" checked={st.settings.autoDeal} onChange={(e) => session.updateSettings({ autoDeal: e.target.checked })} />
              </Box>
            </Tooltip>
          )}
          <Button
            variant="contained"
            startIcon={<PlayArrowIcon />}
            disabled={session.handInProgress || t.members.length < 2}
            onClick={() => void session.startHand()}
            data-testid="deal-next"
          >
            {st.dealing ? 'Shuffling…' : countdown !== null ? `Next hand in ${countdown}s` : 'Deal next hand'}
          </Button>
        </>
      )}
    </Box>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <Box sx={{ textAlign: 'right', minWidth: 64 }}>
      <Typography sx={{ fontSize: 10.5, color: '#78909c', fontWeight: 700, letterSpacing: 1 }}>{label}</Typography>
      <Typography sx={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} data-testid={testId}>
        {value}
      </Typography>
    </Box>
  );
}

function useCountdown(at?: number): number | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}
