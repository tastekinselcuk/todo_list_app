import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import mobileCssCompat from './scripts/mobile-css-compat.mjs'

export default {
  plugins: [tailwindcss(), autoprefixer(), mobileCssCompat()],
};
