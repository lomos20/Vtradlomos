import { createRoot } from 'react-dom/client';
import App from './App';
import { installMarketSignalReplacementPolicy } from './services/installMarketSignalReplacementPolicy';
import './index.css';

// Install synchronously before the broadcaster's delayed initialization.
installMarketSignalReplacementPolicy();

createRoot(document.getElementById('root')!).render(<App />);
