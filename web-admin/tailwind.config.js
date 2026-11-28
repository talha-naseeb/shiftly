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
        brand: {
          50: '#F0FDFA',
          100: '#CCFBF1',
          400: '#2DD4BF',
          500: '#0D9488',
          600: '#0F766E',
          700: '#115E59',
          800: '#134E4A',
          navy: '#0B1F24',
          navyDark: '#071418',
          teal: '#10D98E',
        },
        macq: {
          navy: '#0B1F24',
          dark: '#071418',
          orange: '#0D9488',
          teal: '#10D98E',
          coral: '#E11D48',
          surfaceLight: '#F8FAFC',
          surfaceDark: '#090D10',
          cardDark: '#11161B',
          borderDark: '#1F2933',
        },
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(15 23 42 / 0.03)',
        elevated: '0 10px 24px -6px rgb(15 23 42 / 0.12), 0 4px 8px -4px rgb(15 23 42 / 0.05)',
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
