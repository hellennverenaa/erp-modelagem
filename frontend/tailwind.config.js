/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: '#1d4ed8',
          'primary-hover': '#1e40af',
          'primary-light': '#eff6ff',
          'primary-dark': '#0b1320',
          accent: '#0284c7',
          'accent-hover': '#0369a1',
        },
        surface: {
          canvas: '#f4f6f9',
          muted: '#e9eef5',
          card: '#ffffff',
          elevated: '#ffffff',
          sidebar: '#0b1320',
          'sidebar-elevated': '#132033',
        },
        content: {
          primary: '#0b1320',
          secondary: '#2d3a4f',
          muted: '#526075',
          subtle: '#7b8a9e',
          inverse: '#f8fafc',
        },
        border: {
          subtle: '#e2e8f0',
          default: '#cbd5e1',
          strong: '#94a3b8',
        },
        status: {
          success: {
            bg: '#f8fafc',
            text: '#0f172a',
            border: '#cbd5e1',
            dot: '#15803d',
          },
          warning: {
            bg: '#f8fafc',
            text: '#334155',
            border: '#cbd5e1',
            dot: '#64748b',
          },
          danger: {
            bg: '#fef2f2',
            text: '#991b1b',
            border: '#fecaca',
            dot: '#dc2626',
          },
          info: {
            bg: '#eff6ff',
            text: '#1e3a8a',
            border: '#bfdbfe',
            dot: '#1d4ed8',
          },
          purple: {
            bg: '#eff6ff',
            text: '#1e3a8a',
            border: '#bfdbfe',
            dot: '#1d4ed8',
          },
          neutral: {
            bg: '#f8fafc',
            text: '#475569',
            border: '#e2e8f0',
            dot: '#94a3b8',
          },
        },
      },
      fontFamily: {
        sans: [
          '"Inter"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
        display: [
          '"Inter"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
        rastreamento: [
          '"Plus Jakarta Sans"',
          '"Inter"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        control: '0.5rem',
        card: '0.75rem',
        panel: '1rem',
        pill: '9999px',
      },
      boxShadow: {
        card: '0 1px 3px rgba(11, 19, 32, 0.05), 0 1px 2px rgba(11, 19, 32, 0.03)',
        elevated: '0 4px 14px -2px rgba(11, 19, 32, 0.08), 0 2px 6px -1px rgba(11, 19, 32, 0.04)',
        modal: '0 20px 50px -12px rgba(11, 19, 32, 0.24)',
        focus: '0 0 0 3px rgba(29, 78, 216, 0.18)',
      },
    },
  },
  plugins: [],
}
