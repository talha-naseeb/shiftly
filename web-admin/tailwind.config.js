/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--font-sans)',
          'Plus Jakarta Sans',
          'Tajawal',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      colors: {
        surface: {
          canvas: 'rgb(var(--surface-canvas) / <alpha-value>)',
          card: 'rgb(var(--surface-card) / <alpha-value>)',
          subtle: 'rgb(var(--surface-subtle) / <alpha-value>)',
        },
        ink: {
          primary: 'rgb(var(--ink-primary) / <alpha-value>)',
          secondary: 'rgb(var(--ink-secondary) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
        },
        line: {
          DEFAULT: 'rgb(var(--border-default) / <alpha-value>)',
        },
        // Theme 2 — Emerald + Sand (Phase D retokenization; keys unchanged so
        // every existing brand-*/macq-* class keeps working).
        brand: {
          50: '#ECFDF5',
          100: '#D1FAE5',
          400: '#34D399',
          500: '#10B981',
          600: '#059669',
          700: '#047857',
          800: '#065F46',
          navy: '#06231B',
          navyDark: '#04150F',
          teal: '#10B981',
        },
        sand: {
          50: '#FBF8F1',
          100: '#F7F3EA',
          200: '#EFE7D3',
          300: '#E3D5B8',
          400: '#D3BC8A',
        },
        gold: {
          DEFAULT: '#C9A227',
          500: '#C9A227',
          600: '#A9861D',
        },
        macq: {
          navy: '#06231B',
          dark: '#04150F',
          orange: '#059669',
          teal: '#10B981',
          coral: '#E11D48',
          surfaceLight: '#F7F3EA',
          surfaceDark: '#05110C',
          cardDark: '#0A1C14',
          borderDark: '#1D3327',
        },
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(6 40 28 / 0.05)',
        elevated: '0 10px 24px -6px rgb(6 40 28 / 0.14), 0 4px 8px -4px rgb(6 40 28 / 0.06)',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.18s ease-out both',
      },
    },
  },
  plugins: [],
};
