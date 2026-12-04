/** Okumkom brand theme. Colours are taken from the company logo. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          orange: '#FFA901',
          'orange-dark': '#E09400',
          green: '#0A7858',
          'green-dark': '#075C43',
          ink: '#111111',
          cream: '#F0EDE4',
          paper: '#FAF8F3',
          line: '#E2DDD0',
          muted: '#6B675E',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      borderRadius: { pill: '9999px', card: '20px' },
      boxShadow: {
        card: '0 1px 2px rgba(17,17,17,0.04), 0 8px 24px rgba(17,17,17,0.05)',
      },
    },
  },
  plugins: [],
}
