/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f8ff',
          100: '#e0f1fe',
          200: '#bae3fd',
          300: '#7dcdfb',
          400: '#38b4f6',
          500: '#0e9be6',
          600: '#0280c4',
          700: '#03669f',
          800: '#075783',
          900: '#0c486c',
        },
        // Tema claro: fondos blancos y celeste muy suave (antes era oscuro)
        surface: {
          50: '#f8f8f8',
          100: '#f0f0f0',
          200: '#e0e0e0',
          600: '#a9d2ee',
          650: '#c3e0f3',
          700: '#d3e8f6',
          750: '#e2f0fa',
          800: '#eef6fc',
          850: '#f7fbfe',
          900: '#ffffff',
          950: '#f3f9fe',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
