import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installNativeApiBridge } from './lib/nativeApiBridge.ts';
import { installAuthenticatedApiFetch } from './lib/authenticatedFetch.ts';
import './index.css';

installNativeApiBridge();
installAuthenticatedApiFetch();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
