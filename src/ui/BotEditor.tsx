import {
  Autocomplete, Box, Card, CardContent, Collapse, FormControl, IconButton, InputLabel, MenuItem, Select, TextField, Tooltip, Typography,
} from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import { useState } from 'react';
import { DEFAULT_MODELS, type AgentConfig, type BotStyle, type ProviderKind } from '../agents/types';
import { PERSONAS, getPersona, pickPersonas } from '../agents/personas';

type BotDraft = Omit<AgentConfig, 'id'>;

interface Props {
  player: BotDraft;
  onChange: (p: BotDraft) => void;
  /** Whether the browser's built-in LanguageModel is usable here. */
  localAvailable: boolean;
}

const PROVIDERS: Array<{ value: ProviderKind; label: string }> = [
  { value: 'local', label: 'Browser LanguageModel (on-device, free) — default' },
  { value: 'openai', label: 'OpenAI / OpenAI-compatible API' },
  { value: 'anthropic', label: 'Anthropic Claude API' },
  { value: 'bot', label: 'Built-in rule bot (no AI)' },
];

const EFFORTS: Record<'openai' | 'anthropic', string[]> = {
  openai: ['', 'minimal', 'low', 'medium', 'high'],
  anthropic: ['', 'low', 'medium', 'high', 'xhigh', 'max'],
};

/** Bot configuration form (ported from agent-holdem's player editor). */
export function BotEditor({ player, onChange, localAvailable }: Props) {
  const [advanced, setAdvanced] = useState(false);
  const set = (patch: Partial<AgentConfig>) => onChange({ ...player, ...patch });
  const isApi = player.provider === 'openai' || player.provider === 'anthropic';
  return (
    <Card variant="outlined">
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, '&:last-child': { pb: 2 } }}>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <TextField size="small" label="Name" value={player.name} onChange={(e) => set({ name: e.target.value.slice(0, 20) })} sx={{ width: 150 }} slotProps={{ htmlInput: { 'data-testid': 'bot-name' } }} />
          <FormControl size="small" sx={{ flex: 1, minWidth: 200 }}>
            <InputLabel>Agent</InputLabel>
            <Select label="Agent" data-testid="bot-provider" value={player.provider} onChange={(e) => set({ provider: e.target.value as ProviderKind, model: undefined, effort: undefined })}>
              {PROVIDERS.map((p) => (
                <MenuItem key={p.value} value={p.value}>
                  {p.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {player.provider !== 'bot' && (
            <Tooltip title="Advanced options">
              <IconButton size="small" onClick={() => setAdvanced((a) => !a)} color={advanced ? 'primary' : 'default'}>
                <TuneIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>

        {player.provider === 'local' && !localAvailable && (
          <Typography sx={{ fontSize: 13, color: 'warning.main' }}>
            The built-in LanguageModel (Prompt API) is not available in this browser, so this bot will fall back to the rule bot.
            Use Chrome with built-in AI enabled, or pick an API provider.
          </Typography>
        )}

        {player.provider === 'bot' && (
          <FormControl size="small" sx={{ width: 220 }}>
            <InputLabel>Bot style</InputLabel>
            <Select label="Bot style" value={player.botStyle ?? 'balanced'} onChange={(e) => set({ botStyle: e.target.value as BotStyle })}>
              {['balanced', 'tight', 'loose', 'aggressive', 'random'].map((s) => (
                <MenuItem key={s} value={s}>
                  {s}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {isApi && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Autocomplete
              freeSolo
              size="small"
              options={DEFAULT_MODELS[player.provider]}
              value={player.model ?? ''}
              onInputChange={(_, v) => set({ model: v || undefined })}
              sx={{ flex: 1, minWidth: 200 }}
              renderInput={(params) => <TextField {...params} label="Model" placeholder={DEFAULT_MODELS[player.provider][0]} />}
            />
            <TextField
              size="small"
              type="password"
              label="API key"
              autoComplete="off"
              value={player.apiKey ?? ''}
              onChange={(e) => set({ apiKey: e.target.value.trim() || undefined })}
              sx={{ flex: 1, minWidth: 200 }}
              helperText="Stays in this browser; sent only to the provider"
            />
          </Box>
        )}

        {player.provider !== 'bot' && (
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <FormControl size="small" sx={{ flex: 1 }}>
              <InputLabel>Character</InputLabel>
              <Select
                label="Character"
                value={player.persona ?? ''}
                onChange={(e) => {
                  let id = e.target.value as string;
                  if (id === 'random') id = pickPersonas(1, Math.floor(Math.random() * 1e9), player.persona ? [player.persona] : [])[0].id;
                  const prev = player.persona ? getPersona(player.persona) : undefined;
                  const next = id ? getPersona(id) : undefined;
                  // Rename only if the name was the previous character's default.
                  const rename = next && (!prev || player.name === prev.name);
                  set({ persona: id || undefined, ...(rename ? { name: next!.name } : {}) });
                }}
              >
                <MenuItem value="">
                  <em>None (plain built-in prompt)</em>
                </MenuItem>
                <MenuItem value="random">🎲 Random character</MenuItem>
                {PERSONAS.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name} — {p.tagline}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
        )}

        {player.provider !== 'bot' && (
          <TextField
            size="small"
            multiline
            minRows={2}
            maxRows={8}
            label={player.persona ? "Extra strategy prompt (optional, added after the character)" : "Strategy prompt (optional)"}
            placeholder="e.g. Play tight-aggressive. Steal blinds from late position. Push/fold under 12 BB."
            value={player.strategyPrompt ?? ''}
            onChange={(e) => set({ strategyPrompt: e.target.value || undefined })}
          />
        )}

        <Collapse in={advanced && player.provider !== 'bot'} unmountOnExit>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', pt: 0.5 }}>
            {isApi && (
              <TextField
                size="small"
                label="Base URL (optional)"
                placeholder={player.provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com'}
                value={player.baseUrl ?? ''}
                onChange={(e) => set({ baseUrl: e.target.value.trim() || undefined })}
                sx={{ flex: 2, minWidth: 260 }}
              />
            )}
            {isApi && (
              <FormControl size="small" sx={{ width: 140 }}>
                <InputLabel>Effort</InputLabel>
                <Select label="Effort" value={player.effort ?? ''} onChange={(e) => set({ effort: e.target.value || undefined })}>
                  {EFFORTS[player.provider as 'openai' | 'anthropic'].map((x) => (
                    <MenuItem key={x} value={x}>
                      {x || 'default'}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            {player.provider !== 'anthropic' && (
              <TextField
                size="small"
                type="number"
                label="Temperature"
                value={player.temperature ?? ''}
                onChange={(e) => set({ temperature: e.target.value === '' ? undefined : Number(e.target.value) })}
                slotProps={{ htmlInput: { step: 0.1, min: 0, max: 2 } }}
                sx={{ width: 120 }}
              />
            )}
            {isApi && (
              <TextField
                size="small"
                type="number"
                label="Max tokens"
                value={player.maxTokens ?? ''}
                onChange={(e) => set({ maxTokens: e.target.value === '' ? undefined : Number(e.target.value) })}
                sx={{ width: 120 }}
              />
            )}
            <TextField
              size="small"
              type="number"
              label="Timeout (s)"
              value={player.timeoutMs ? player.timeoutMs / 1000 : ''}
              onChange={(e) => set({ timeoutMs: e.target.value === '' ? undefined : Number(e.target.value) * 1000 })}
              sx={{ width: 120 }}
            />
          </Box>
        </Collapse>
      </CardContent>
    </Card>
  );
}
