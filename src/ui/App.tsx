import { Box, CircularProgress, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { GameSession } from '../net/session';
import { SessionContext, useTable } from './hooks';
import { Lobby } from './Lobby';
import { TablePage } from './TablePage';

let sessionPromise: Promise<GameSession> | null = null;

export function App() {
  const [session, setSession] = useState<GameSession | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    // One session per tab (StrictMode mounts effects twice in development).
    sessionPromise ??= GameSession.create();
    sessionPromise.then(setSession, (e) => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <Centered>Could not start: {error}</Centered>;
  if (!session) {
    return (
      <Centered>
        <CircularProgress size={28} sx={{ mb: 2 }} />
        <div>Generating your keys…</div>
      </Centered>
    );
  }
  return (
    <SessionContext.Provider value={session}>
      <Screens />
    </SessionContext.Provider>
  );
}

function Screens() {
  const table = useTable();
  const [view, setView] = useState<'auto' | 'lobby'>('auto');
  const inGame = table.round !== undefined;
  // Jump to the table as soon as the first hand is dealt.
  useEffect(() => {
    if (inGame) setView('auto');
  }, [table.round, inGame]);
  if (inGame && view === 'auto') return <TablePage onOpenLobby={() => setView('lobby')} />;
  return <Lobby onBackToTable={inGame ? () => setView('auto') : undefined} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <Typography component="div" sx={{ color: 'text.secondary', textAlign: 'center' }}>
        {children}
      </Typography>
    </Box>
  );
}
