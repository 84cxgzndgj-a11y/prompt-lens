import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../ui/styles.css';
import './companion.css';
import { CompanionApp } from './CompanionApp.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CompanionApp />
  </StrictMode>,
);
