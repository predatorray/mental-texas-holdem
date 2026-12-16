import { Box, Typography } from '@mui/material';

const DENOMS: Array<[number, string, string]> = [
  [100000, '#212121', '#ffca28'],
  [25000, '#7b1fa2', '#fff'],
  [5000, '#ff6f00', '#fff'],
  [1000, '#263238', '#fff'],
  [500, '#6a1b9a', '#fff'],
  [100, '#111', '#eee'],
  [25, '#2e7d32', '#fff'],
  [5, '#c62828', '#fff'],
  [1, '#eceff1', '#455a64'],
];

/** Visual chip stack (max 6 chips) + amount label. */
export function ChipStack({ amount, size = 22, label = true }: { amount: number; size?: number; label?: boolean }) {
  if (amount <= 0) return null;
  const chips: Array<[string, string]> = [];
  let rest = amount;
  for (const [v, bg, edge] of DENOMS) {
    while (rest >= v && chips.length < 6) {
      chips.push([bg, edge]);
      rest -= v;
    }
  }
  if (!chips.length) chips.push([DENOMS[DENOMS.length - 1][1], DENOMS[DENOMS.length - 1][2]]);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ position: 'relative', width: size, height: size + (chips.length - 1) * 3 }}>
        {chips.map(([bg, edge], i) => (
          <Box
            key={i}
            sx={{
              position: 'absolute',
              left: 0,
              bottom: i * 3,
              width: size,
              height: size,
              borderRadius: '50%',
              bgcolor: bg,
              border: `3px dashed ${edge}`,
              boxShadow: '0 1px 2px rgba(0,0,0,.6)',
            }}
          />
        ))}
      </Box>
      {label && (
        <Typography sx={{ fontWeight: 700, fontSize: 15, color: '#fff', textShadow: '0 1px 2px #000', fontVariantNumeric: 'tabular-nums' }}>
          {amount.toLocaleString()}
        </Typography>
      )}
    </Box>
  );
}
