// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { createRoot } from 'react-dom/client';
import App from './App';
import { useStore } from './store';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { applyTheme } from './components/ui/theme';

applyTheme();

createRoot(document.getElementById('root')!).render(<App />);

// Handy for debugging and for the Playwright smoke test.
(window as unknown as { __store: typeof useStore }).__store = useStore;
