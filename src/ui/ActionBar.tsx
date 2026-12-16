import { Box, Button, Slider, TextField, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { useSession, useTable } from './hooks';
import { legalActionsFor, type ActionRequest } from '../table/legal';

/** Fold / check / call / bet-raise (slider + presets) / all-in for the local human. */
export function ActionBar() {
  const session = useSession();
  const t = useTable();
  const legal = useMemo(() => legalActionsFor(t, session.myId), [t, session.myId]);
  const [raiseTo, setRaiseTo] = useState(0);
  const [busy, setBusy] = useState(false);
  const ready = !!legal && (t.holes[session.myId]?.length ?? 0) === 2;

  useEffect(() => {
    if (legal) setRaiseTo(legal.minRaiseTo);
    setBusy(false);
  }, [legal?.minRaiseTo, legal?.maxRaiseTo, t.turn?.player, t.streetsCompleted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!legal) return null;
  const act = async (req: ActionRequest) => {
    setBusy(true);
    try {
      await session.act(req);
    } catch {
      setBusy(false);
    }
  };
  const disabled = busy || !ready;
  const potAfterCall = legal.pot + legal.callAmount;
  const presets: Array<[string, number]> = [
    ['Min', legal.minRaiseTo],
    ['½ Pot', legal.currentBet + Math.round(potAfterCall / 2)],
    ['Pot', legal.currentBet + potAfterCall],
  ];
  const clamp = (v: number) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(v)));

  return (
    <Box
      data-testid="action-bar"
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.25, bgcolor: 'rgba(13,17,23,.94)', border: '1px solid rgba(129,199,132,.45)',
        borderRadius: 3, px: 2, py: 1.25, boxShadow: '0 8px 30px rgba(0,0,0,.6)',
        '& > *': { flexShrink: 0 }, '& .MuiButton-root': { whiteSpace: 'nowrap' },
      }}
    >
      <Typography sx={{ fontWeight: 700, color: '#a5d6a7', mr: 0.5, whiteSpace: 'nowrap' }}>Your turn</Typography>
      <Button variant="contained" color="error" disabled={disabled} onClick={() => act({ type: 'fold' })} data-testid="action-fold">
        Fold
      </Button>
      {legal.canCheck ? (
        <Button
          variant="contained"
          disabled={disabled}
          onClick={() => act({ type: 'check' })}
          data-testid="action-check"
          sx={{
            // Light, clearly clickable; MUI's disabled style below stays visibly different.
            bgcolor: '#f5f7fa',
            color: '#0d1117',
            '&:hover': { bgcolor: '#ffffff' },
            '&.Mui-disabled': { bgcolor: 'rgba(255,255,255,.12)', color: 'rgba(255,255,255,.3)' },
          }}
        >
          Check
        </Button>
      ) : (
        <Button variant="contained" color="info" disabled={disabled} onClick={() => act({ type: 'call' })} data-testid="action-call">
          {legal.callAmount >= legal.stack ? `Call all-in ${legal.callAmount}` : `Call ${legal.callAmount}`}
        </Button>
      )}
      {legal.canRaise && (
        <>
          <Box sx={{ width: '1px', height: 36, bgcolor: 'rgba(255,255,255,.12)', mx: 0.5, flexShrink: 0 }} />
          {presets.map(([label, v]) => (
            <Button key={label} size="small" variant="outlined" disabled={disabled} onClick={() => setRaiseTo(clamp(v))} sx={{ minWidth: 0, px: 1 }}>
              {label}
            </Button>
          ))}
          <Slider
            size="small"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            value={raiseTo}
            onChange={(_, v) => setRaiseTo(v as number)}
            sx={{ width: 150, mx: 1 }}
            disabled={disabled}
            aria-label="Raise amount"
          />
          <TextField
            size="small"
            type="number"
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
            onBlur={() => setRaiseTo(clamp(raiseTo))}
            sx={{ width: 80 }}
            slotProps={{ htmlInput: { min: legal.minRaiseTo, max: legal.maxRaiseTo, 'data-testid': 'raise-amount' } }}
          />
          <Button
            variant="contained"
            color="warning"
            disabled={disabled}
            onClick={() => act({ type: legal.isBet ? 'bet' : 'raise', amount: clamp(raiseTo) })}
            data-testid="action-raise"
            sx={{ whiteSpace: 'nowrap' }}
          >
            {legal.isBet ? 'Bet' : 'Raise to'} {clamp(raiseTo)}
          </Button>
        </>
      )}
      <Button variant="contained" color="secondary" disabled={disabled} onClick={() => act({ type: 'allin' })} data-testid="action-allin" sx={{ whiteSpace: 'nowrap' }}>
        All-in {legal.stack}
      </Button>
    </Box>
  );
}
