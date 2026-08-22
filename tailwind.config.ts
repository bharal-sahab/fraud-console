import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ground: 'var(--color-ground)',
        surface: 'var(--color-surface)',
        'surface-raised': 'var(--color-surface-raised)',
        hairline: 'var(--color-hairline)',
        'text-primary': 'var(--color-text-primary)',
        'text-muted': 'var(--color-text-muted)',
        accent: 'var(--color-accent)',
        approve: 'var(--color-approve)',
        'step-up': 'var(--color-step-up)',
        decline: 'var(--color-decline)',
        positive: 'var(--color-positive)',
        negative: 'var(--color-negative)',
      },
      fontFamily: {
        sans: ['var(--font-ibm-plex-sans)', 'ui-sans-serif', 'sans-serif'],
        mono: ['var(--font-ibm-plex-mono)', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        11: ['11px', { lineHeight: '16px', letterSpacing: '0.08em' }],
        12: ['12px', { lineHeight: '16px' }],
        14: ['14px', { lineHeight: '20px' }],
        16: ['16px', { lineHeight: '24px' }],
        20: ['20px', { lineHeight: '28px' }],
        28: ['28px', { lineHeight: '36px' }],
        40: ['40px', { lineHeight: '48px' }],
      },
    },
  },
  plugins: [],
};

export default config;
