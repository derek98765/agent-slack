import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../App.tsx';
import '../../index.css';
import FirstRunV2 from './FirstRunV2.tsx';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FirstRunV2><App /></FirstRunV2>
  </React.StrictMode>,
);
