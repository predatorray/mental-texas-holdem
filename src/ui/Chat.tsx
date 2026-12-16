import { Box, IconButton, TextField, Typography } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import { useEffect, useRef, useState } from 'react';
import { colorOf, useNameOf, useSession, useTable } from './hooks';

/** Table chat (ChatRoom text messages, public). */
export function ChatPanel({ title = true, dense = false }: { title?: boolean; dense?: boolean }) {
  const session = useSession();
  const table = useTable();
  const nameOf = useNameOf();
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [table.chat.length]);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    session.sendChat(t);
    setText('');
  };
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      {title && <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1, mb: 0.75 }}>CHAT</Typography>}
      <Box ref={ref} data-testid="chat-messages" sx={{ overflowY: 'auto', flex: 1, minHeight: dense ? 60 : 120, pr: 0.5, scrollbarWidth: 'thin' }}>
        {table.chat.length === 0 && <Typography sx={{ fontSize: 13, color: '#607d8b', fontStyle: 'italic' }}>No messages yet.</Typography>}
        {table.chat.map((m) => (
          <Box key={m.id} data-testid="chat-message" sx={{ mb: 0.5, fontSize: 13.5, lineHeight: 1.35, wordBreak: 'break-word' }}>
            <Box component="span" sx={{ color: colorOf(m.from), fontWeight: 700 }}>
              {m.from === session.myId ? 'You' : nameOf(m.from)}:
            </Box>{' '}
            <Box component="span" sx={{ color: '#eceff1' }}>
              {m.text}
            </Box>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', gap: 0.5, mt: 1 }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Say something…"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 500))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          slotProps={{ htmlInput: { 'data-testid': 'chat-input' } }}
        />
        <IconButton onClick={send} color="primary" aria-label="Send" data-testid="chat-send">
          <SendIcon fontSize="small" />
        </IconButton>
      </Box>
    </Box>
  );
}
