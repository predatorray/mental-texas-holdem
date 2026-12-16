import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#4caf50' },
    secondary: { main: '#ffca28' },
    background: { default: '#0e1116', paper: '#161b22' },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
});

export const FELT = {
  rim: '#3e2a1a',
  rimHighlight: '#5d4030',
  felt: '#1d6b3f',
  feltDark: '#11502c',
  line: 'rgba(255,255,255,0.12)',
};
