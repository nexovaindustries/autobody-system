import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import App from './App';
import { MotionConfig } from 'motion/react';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        {/* Respeta "reducir movimiento" del sistema operativo */}
        <MotionConfig reducedMotion="user">
          <App />
        </MotionConfig>
        <Toaster
          position="top-right"
          toastOptions={{
            style: { background: '#ffffff', color: '#1e293b', border: '1px solid #d3e8f6' },
            success: { iconTheme: { primary: '#0e9be6', secondary: '#fff' } },
          }}
        />
      </HashRouter>
    </QueryClientProvider>
  </React.StrictMode>
);
