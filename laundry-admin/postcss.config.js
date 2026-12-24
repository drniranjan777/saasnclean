import { fileURLToPath } from 'node:url';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import rtlCss from './i18n/rtl-css.js';

export default {
  plugins: [
    // Explicit path so Tailwind finds its config even when Vite is started from another folder
    tailwindcss({ config: fileURLToPath(new URL('./tailwind.config.js', import.meta.url)) }),
    rtlCss(),
    autoprefixer(),
  ],
};
