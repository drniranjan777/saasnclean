import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { startCompany } from './api/company';
import { loadLanguage, tServer } from './i18n';
import { startPwa } from './pwa';
import { AskHost } from './components/AskDialog';
import './index.css';

startCompany();
startPwa();

// Messages from the server are shown as toasts: in the panel's language
for (const kind of ['success', 'error']) {
  const show = toast[kind];
  toast[kind] = (message, options) => show(tServer(message), options);
}

// The pages come after the language: their texts are looked up as they load
loadLanguage().then(() => import('./App')).then(({ default: App }) => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
        <AskHost />
        <Toaster position="top-right" />
      </BrowserRouter>
    </React.StrictMode>
  );
}).catch((error) => {
  console.error(error);
  document.getElementById('root').textContent = 'The page could not be loaded. Check your internet connection and refresh.';
});
