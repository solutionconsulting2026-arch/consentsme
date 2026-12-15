import type { Config } from 'tailwindcss';
import { theme } from './src/theme';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: theme.colors.primary,
          hover: theme.colors.primaryHover,
          soft: theme.colors.primarySoft,
        },
        accent: theme.colors.accent,
        ink: theme.colors.ink,
        muted: theme.colors.muted,
        line: theme.colors.line,
        surface: theme.colors.surface,
        bg: theme.colors.bg,
        success: {
          DEFAULT: theme.colors.success,
          soft: theme.colors.successSoft,
        },
        warning: {
          DEFAULT: theme.colors.warning,
          soft: theme.colors.warningSoft,
        },
        danger: {
          DEFAULT: theme.colors.danger,
          soft: theme.colors.dangerSoft,
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      borderRadius: {
        card: '14px',
      },
      fontSize: {
        '28': ['1.75rem', { lineHeight: '2.25rem', letterSpacing: '-0.02em' }],
        '22': ['1.375rem', { lineHeight: '1.875rem', letterSpacing: '-0.015em' }],
        '16': ['1rem', { lineHeight: '1.5rem' }],
        '14': ['0.875rem', { lineHeight: '1.25rem' }],
        '12': ['0.75rem', { lineHeight: '1rem' }],
      },
    },
  },
  plugins: [],
};

export default config;
