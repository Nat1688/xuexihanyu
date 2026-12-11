import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import './assets/fonts/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/layout.css';
import { initializeVietnameseUi } from './ui-vi';

initializeVietnameseUi();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
