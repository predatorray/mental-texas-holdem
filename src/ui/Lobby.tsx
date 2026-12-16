import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, IconButton,
  InputLabel, Link, MenuItem, Paper, Select, Switch, TextField, Tooltip, Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import TuneIcon from '@mui/icons-material/Tune';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import GitHubIcon from '@mui/icons-material/GitHub';
import { useEffect, useRef, useState } from 'react';
import { colorOf, useNameOf, useSession, useSessionState, useTable } from './hooks';
import { ChatPanel } from './Chat';
import { BotEditor } from './BotEditor';
import { localModelAvailability } from '../agents/localAvailability';
import { PERSONAS, pickPersonas } from '../agents/personas';
import { providerLabel } from '../agents/factory';
import type { AgentConfig } from '../agents/types';
import { GameSession } from '../net/session';

type BotDraft = Omit<AgentConfig, 'id'>;
const DRAFT_KEY = 'mental-holdem:botDraft';

function useLocalModelAvailable(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    localModelAvailability().then((a) => setOk(a !== 'unsupported' && a !== 'unavailable'));
  }, []);
  return ok;
}

export function Lobby({ onBackToTable }: { onBackToTable?: () => void }) {
  const session = useSession();
  const table = useTable();
  const st = useSessionState();
  const nameOf = useNameOf();
  const localAvailable = useLocalModelAvailable();
  const [name, setName] = useState(session.myName);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<BotDraft | null>(null);
  const host = session.isHost;
  const inHand = session.handInProgress;

  // Personas picked by clicks whose bot has not joined yet (several quick clicks).
  const reserved = useRef(new Set<string>());
  const newDraft = (): BotDraft => {
    const taken = [...session.snapshot.bots.map((b) => b.config.persona ?? ''), ...reserved.current];
    const persona = pickPersonas(1, Math.floor(Math.random() * 1e9), taken)[0];
    reserved.current.add(persona.id);
    let saved: Partial<BotDraft> = {};
    try {
      saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
    } catch {
      /* ignore */
    }
    return {
      provider: localAvailable ? 'local' : 'bot',
      botStyle: 'balanced',
      ...saved,
      name: persona.name,
      persona: persona.id,
    };
  };
  const quickAdd = () => void session.addBot({ ...newDraft(), provider: localAvailable ? 'local' : 'bot' });

  // Host sees every connected peer; a guest sees the peers that announced a name.
  const ids = host ? table.members : Array.from(new Set([...table.members, ...Object.keys(table.names)]));
  const players = ids.length ? ids : [session.myId];
  const saveName = () => session.setName(name.trim().slice(0, 20));

  return (
    <Box sx={{ minHeight: '100vh', background: 'radial-gradient(ellipse at 30% 0%, #1b2430 0%, #0b0e13 60%)', py: { xs: 2, md: 5 }, px: { xs: 1.5, md: 3 } }}>
      <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3, flexWrap: 'wrap' }}>
          <Typography sx={{ fontSize: 40, lineHeight: 1 }}>♠️</Typography>
          <Box sx={{ flex: 1, minWidth: 240 }}>
            <Typography variant="h4" sx={{ fontWeight: 800, letterSpacing: 0.5 }}>
              Mental Hold'em
            </Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              Serverless, provably fair Texas Hold'em: play friends peer-to-peer over WebRTC, AI bots in your browser, or both.
            </Typography>
          </Box>
          {onBackToTable && (
            <Button variant="contained" endIcon={<ArrowForwardIcon />} onClick={onBackToTable} data-testid="back-to-table">
              Back to the table
            </Button>
          )}
          <Tooltip title="Source on GitHub">
            <IconButton component="a" href="https://github.com/predatorray/mental-texas-holdem" target="_blank" rel="noreferrer">
              <GitHubIcon />
            </IconButton>
          </Tooltip>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.35fr 1fr' }, gap: 2.5 }}>
          <Paper sx={{ p: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2.5 }} data-testid="lobby">
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <TextField
                size="small"
                label="Your name"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 20))}
                onBlur={saveName}
                onKeyDown={(e) => e.key === 'Enter' && saveName()}
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { 'data-testid': 'name-input' } }}
              />
              <Button variant="outlined" onClick={saveName} data-testid="name-save">
                Save
              </Button>
            </Box>

            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
                <SectionTitle>INVITE FRIENDS</SectionTitle>
                <Box sx={{ flex: 1 }} />
                <Chip
                  size="small"
                  data-testid="remote-status"
                  label={st.remoteStatus === 'online' ? 'Online' : st.remoteStatus === 'connecting' ? 'Connecting…' : 'Offline — bots only'}
                  color={st.remoteStatus === 'online' ? 'success' : st.remoteStatus === 'connecting' ? 'default' : 'warning'}
                  variant="outlined"
                />
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <TextField size="small" fullWidth value={session.inviteUrl} slotProps={{ htmlInput: { readOnly: true, 'data-testid': 'invite-link' } }} />
                <Tooltip title={copied ? 'Copied!' : 'Copy link'}>
                  <IconButton
                    onClick={() => {
                      void navigator.clipboard?.writeText(session.inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    aria-label="Copy invite link"
                  >
                    <ContentCopyIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Box>
              <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>
                Anyone with this link joins your table directly from their browser. Cards are shuffled and dealt with the mental poker
                protocol, so nobody — not even the host — can peek.
              </Typography>
            </Box>

            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.75 }}>
                <SectionTitle>PLAYERS ({players.length})</SectionTitle>
              </Box>
              <Box data-testid="player-list" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {players.map((id) => {
                  const bot = st.bots.find((b) => b.id === id);
                  const isHostPeer = host ? id === session.myId : id === session.hostId;
                  return (
                    <Box
                      key={id}
                      data-testid="player-row"
                      sx={{ display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'rgba(255,255,255,.04)', borderRadius: 2, px: 1.5, py: 0.75 }}
                    >
                      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: colorOf(id), flexShrink: 0 }} />
                      {bot && <SmartToyIcon fontSize="small" sx={{ color: '#90a4ae' }} />}
                      <Typography sx={{ fontWeight: 600 }} data-testid="player-name">
                        {nameOf(id)}
                      </Typography>
                      {id === session.myId && <Chip size="small" label="You" />}
                      {isHostPeer && <Chip size="small" label="Host" variant="outlined" />}
                      {bot && (
                        <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary', flex: 1, minWidth: 0 }} title={bot.note.status}>
                          {providerLabel(bot.config)}
                          {bot.note.fallback ? ' · fallback: rule bot' : bot.note.status ? ` · ${bot.note.status}` : ''}
                        </Typography>
                      )}
                      <Box sx={{ flex: bot ? 0 : 1 }} />
                      {table.stacks[id] !== undefined && (
                        <Typography sx={{ fontWeight: 700, color: '#a5d6a7', fontVariantNumeric: 'tabular-nums' }}>{table.stacks[id]}</Typography>
                      )}
                      {bot && host && (
                        <Tooltip title={inHand ? 'Bots can leave between hands' : 'Remove bot'}>
                          <span>
                            <IconButton size="small" disabled={inHand} onClick={() => session.removeBot(id)} aria-label="Remove bot">
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      )}
                    </Box>
                  );
                })}
              </Box>
              {host && (
                <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                  <Button variant="outlined" startIcon={<SmartToyIcon />} onClick={quickAdd} data-testid="add-bot">
                    Add AI bot
                  </Button>
                  <Button variant="text" startIcon={<TuneIcon />} onClick={() => setEditing(newDraft())} data-testid="add-custom-bot">
                    Custom bot…
                  </Button>
                </Box>
              )}
              {host && (
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 1 }}>
                  Bots are full peers running in this tab: each one takes part in the shuffle with its own keys and only ever sees its own
                  cards. Default brain: the browser's built-in LanguageModel{localAvailable ? '' : ' (not available here — the rule bot is used)'}.
                </Typography>
              )}
            </Box>

            {host && <Settings />}

            {st.error && <Alert severity="error">{st.error}</Alert>}

            {host ? (
              <Button
                size="large"
                variant="contained"
                startIcon={<PlayArrowIcon />}
                disabled={table.members.length < 2 || inHand}
                onClick={() => void session.startHand()}
                data-testid="start-game"
              >
                {st.dealing ? 'Shuffling the deck…' : table.round ? 'Deal next hand' : table.members.length < 2 ? 'Invite a friend or add a bot to start' : 'Start the game'}
              </Button>
            ) : (
              <Alert severity="info" data-testid="waiting-for-host">
                {table.status === 'HostConnected' ? 'Connected. Waiting for the host to deal…' : 'Connecting to the host…'}
              </Alert>
            )}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Link component="button" variant="body2" onClick={() => GameSession.resetAndReload()} sx={{ color: 'text.secondary' }}>
                Leave and create a new table
              </Link>
            </Box>
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', minHeight: 360 }}>
            <ChatPanel />
          </Paper>
        </Box>
      </Box>

      <Dialog open={!!editing} onClose={() => setEditing(null)} maxWidth="md" fullWidth>
        <DialogTitle>Add a bot</DialogTitle>
        <DialogContent>
          {editing && <BotEditor player={editing} onChange={setEditing} localAvailable={localAvailable} />}
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 1.5 }}>
            {PERSONAS.length} characters available. API keys never leave this browser except to call the provider you chose.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>Cancel</Button>
          <Button
            variant="contained"
            data-testid="add-bot-confirm"
            onClick={() => {
              if (!editing) return;
              // Remember the choice of brain (without the key) for the next bot.
              const { provider, model, baseUrl, botStyle, effort, temperature } = editing;
              localStorage.setItem(DRAFT_KEY, JSON.stringify({ provider, model, baseUrl, botStyle, effort, temperature }));
              void session.addBot(editing);
              setEditing(null);
            }}
          >
            Add bot
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1 }}>{children}</Typography>;
}

function Settings() {
  const session = useSession();
  const { settings } = useSessionState();
  const set = session.updateSettings.bind(session);
  return (
    <Box>
      <SectionTitle>TABLE SETTINGS</SectionTitle>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mt: 1 }}>
        <TextField
          size="small"
          type="number"
          label="Buy-in (chips)"
          value={settings.initialFundAmount}
          onChange={(e) => {
            const v = Math.floor(Number(e.target.value));
            if (v > 0) set({ initialFundAmount: v });
          }}
          sx={{ width: 140 }}
          slotProps={{ htmlInput: { min: 2, 'data-testid': 'buy-in' } }}
          helperText="Blinds 1/2"
        />
        <FormControl size="small" sx={{ width: 150 }}>
          <InputLabel>Shuffle key size</InputLabel>
          <Select label="Shuffle key size" value={settings.bits} onChange={(e) => set({ bits: Number(e.target.value) })}>
            {[32, 64, 128, 256].map((b) => (
              <MenuItem key={b} value={b}>
                {b} bits{b === 32 ? ' (fast)' : b >= 128 ? ' (slow)' : ''}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ width: 150 }}>
          <InputLabel>Bot think time</InputLabel>
          <Select label="Bot think time" value={settings.botMinThinkMs} onChange={(e) => set({ botMinThinkMs: Number(e.target.value) })}>
            {[0, 500, 900, 1500, 3000].map((b) => (
              <MenuItem key={b} value={b}>
                {b === 0 ? 'instant' : `≥ ${b / 1000}s`}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel control={<Switch checked={settings.autoDeal} onChange={(e) => set({ autoDeal: e.target.checked })} />} label="Auto-deal next hand" />
        <FormControlLabel control={<Switch checked={settings.botTalk} onChange={(e) => set({ botTalk: e.target.checked })} />} label="Bots chat their reasoning" />
      </Box>
    </Box>
  );
}
