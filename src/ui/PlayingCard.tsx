import { Box } from '@mui/material';
import { SUIT_SYMBOL, type Suit } from '../agents/engine/cards';

interface Props {
  card?: string;
  faceDown?: boolean;
  size?: number; // width in px
  highlight?: boolean;
  dim?: boolean;
}

const RED: Suit[] = ['h', 'd'];

/** Minimal CSS playing card. Height = 1.4 × width. */
export function PlayingCard({ card, faceDown, size = 56, highlight, dim }: Props) {
  const h = Math.round(size * 1.4);
  if (!card || faceDown) {
    return (
      <Box
        sx={{
          width: size,
          height: h,
          borderRadius: `${size * 0.1}px`,
          border: '2px solid #fff',
          background: 'repeating-linear-gradient(45deg, #1e3a8a 0 6px, #2547a8 6px 12px)',
          boxShadow: '0 2px 6px rgba(0,0,0,.45)',
          opacity: dim ? 0.45 : 1,
          flexShrink: 0,
        }}
      />
    );
  }
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = card[1] as Suit;
  const color = RED.includes(suit) ? '#d32f2f' : '#111';
  return (
    <Box
      sx={{
        width: size,
        height: h,
        borderRadius: `${size * 0.1}px`,
        bgcolor: '#fdfdfd',
        color,
        position: 'relative',
        boxShadow: highlight ? '0 0 0 3px #ffca28, 0 2px 8px rgba(0,0,0,.5)' : '0 2px 6px rgba(0,0,0,.45)',
        opacity: dim ? 0.45 : 1,
        fontWeight: 700,
        userSelect: 'none',
        flexShrink: 0,
        transition: 'opacity .3s, box-shadow .3s',
        animation: 'cardIn .25s ease-out',
        '@keyframes cardIn': { from: { transform: 'translateY(-8px) scale(.9)', opacity: 0 }, to: { transform: 'none', opacity: dim ? 0.45 : 1 } },
      }}
    >
      <Box sx={{ position: 'absolute', top: size * 0.04, left: size * 0.09, lineHeight: 1, textAlign: 'center', fontSize: size * 0.34 }}>
        <div style={{ letterSpacing: rank === '10' ? -2 : 0 }}>{rank}</div>
        <div style={{ fontSize: size * 0.3 }}>{SUIT_SYMBOL[suit]}</div>
      </Box>
      <Box sx={{ position: 'absolute', right: size * 0.08, bottom: size * 0.02, fontSize: size * 0.62, lineHeight: 1 }}>{SUIT_SYMBOL[suit]}</Box>
    </Box>
  );
}
