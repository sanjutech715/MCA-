/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#050507',
        panel: '#0e0f14',
        gold: {
          300: '#f4df8d',
          400: '#e2c15a',
          500: '#d4af37',
          600: '#b38d22',
          700: '#856514',
        },
        silver: {
          300: '#e8ecf2',
          400: '#c0c6d0',
          500: '#98a0ad',
        },
      },
      fontFamily: {
        display: ['"Cinzel"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        gold: '0 0 24px rgba(212, 175, 55, 0.22)',
        'gold-lg': '0 0 40px rgba(212, 175, 55, 0.35)',
      },
    },
  },
  plugins: [],
};
