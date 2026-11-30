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
          primary: '#1e40af',
          'primary-hover': '#1d4ed8',
          'primary-light': '#eff6ff',
          'primary-dark': '#0f172a',
          accent: '#4f46e5',
          'accent-hover': '#4338ca',
        },
        surface: {
          canvas: '#f8fafc',
          muted: '#f1f5f9',
          card: '#ffffff',
          sidebar: '#0d162d',
          'sidebar-elevated': '#111c30',
        },
        content: {
          primary: '#0f172a',
          secondary: '#334155',
          muted: '#64748b',
          subtle: '#94a3b8',
          inverse: '#f8fafc',
        },
        status: {
          success: {
            bg: '#dcfce7',
            text: '#15803d',
            border: '#bbf7d0',
            dot: '#16a34a',
          },
          warning: {
            bg: '#fef3c7',
            text: '#b45309',
            border: '#fde68a',
            dot: '#d97706',
          },
          danger: {
            bg: '#fee2e2',
            text: '#b91c1c',
            border: '#fecaca',
            dot: '#dc2626',
          },
          info: {
            bg: '#dbeafe',
            text: '#1d4ed8',
            border: '#bfdbfe',
            dot: '#2563eb',
          },
          purple: {
            bg: '#ede9fe',
            text: '#6d28d9',
            border: '#ddd6fe',
            dot: '#7c3aed',
          },
          neutral: {
            bg: '#f1f5f9',
            text: '#475569',
            border: '#e2e8f0',
            dot: '#64748b',
          },
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'Geist',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'system-ui',
          'sans-serif',
        ],
        display: ['Geist', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        card: '0.875rem',
        panel: '1rem',
        control: '0.5rem',
        pill: '9999px',
      },
      boxShadow: {
        card: '0 1px 3px rgba(15, 23, 42, 0.04), 0 1px 2px rgba(15, 23, 42, 0.02)',
        elevated: '0 4px 12px -2px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)',
        modal: '0 20px 50px -12px rgba(15, 23, 42, 0.22)',
        focus: '0 0 0 3px rgba(37, 99, 235, 0.14)',
      },
    },
  },
  plugins: [],
}
