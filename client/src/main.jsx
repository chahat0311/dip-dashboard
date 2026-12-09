// FILE: client/src/main.jsx  (browser entry point, loaded by client/index.html)
// Mounts the React app into <div id="root">. BrowserRouter gives every page URL-based routing;
// StrictMode runs extra checks in development only. Global styles come from styles.css.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
