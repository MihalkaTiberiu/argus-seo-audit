/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        ink: '#14160f',
        panel: '#1c1f16',
        panel2: '#262a1e',
        line: '#34382c',
        paper: '#f4f0e4',
        mute: '#a3a894',
        gold: '#e2b15a',
        teal: '#8fbfa8',
        coral: '#e08a6e',
      },
      fontFamily: {
        sans: ['Figtree', 'Segoe UI', 'sans-serif'],
        display: ['Fraunces', 'Georgia', 'serif'],
      },
      boxShadow: {
        inset: 'inset 0 1px 0 rgba(244,240,228,0.04)',
      },
    },
  },
  plugins: [],
};
