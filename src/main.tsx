// ==========================================
// DREAM GROUP CRM - ENTRY POINT
// ==========================================

// CRITICAL: Must be the FIRST import — runs before Redux store initializes.
// Clears localStorage if Vite server was restarted, so authSlice starts clean.
import './utils/serverRestartGuard';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './app/store';
import App from './App';
import { startServerTimeSync } from './utils/serverTime';
import { installOpenDatePickerOnClick } from './utils/openDatePickerOnClick';
import { installBrokenImageFallback } from './utils/brokenImageFallback';
import { installKeepNumericCaret } from './utils/keepNumericCaret';
// master.css must load BEFORE Responsive.css: Responsive.css's job is to
// override master.css's rules inside @media blocks, but @media alone
// doesn't add specificity — for two same-specificity selectors the one
// later in the cascade wins regardless of which is inside a media query.
// With master.css second (the previous order), its unconditional base
// rules (e.g. `.master-table td { padding: 12px 16px; }`) were silently
// winning over Responsive.css's mobile-narrower overrides on every phone
// width, since master.css's own rule always appeared later in the
// concatenated stylesheet. Same reasoning applies to DashboardLayout.tsx's
// separate Responsive.css import — Vite dedupes the module by resolved
// path, so it keeps the position of this first import below and doesn't
// reintroduce the ordering problem.
import './styles/master.css';
import './styles/Responsive.css';
import './index.css';
// Phone layout rules (<640px) — last so they can override page styles.
import './styles/mobile.css';
// V_29.0 — chosen design direction (B), loaded last.
import './styles/styleB.css';

// Calendars take "today" from the server clock (see utils/serverTime.ts),
// so sync it before the first render; capped at a few seconds so a slow
// API never holds the app back.
// Date/time fields open their calendar on a click anywhere in the field.
installOpenDatePickerOnClick();
// Missing uploaded photos show a neutral placeholder, not a broken image.
installBrokenImageFallback();
// Amount boxes keep the cursor where you are typing when commas are re-added.
installKeepNumericCaret();

void startServerTimeSync().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <Provider store={store}>
      <App />
    </Provider>
  );
});