import '@xyflow/react/dist/style.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { cleanSnapshot, useDiagram } from './store/diagramStore';
import { autoSave } from './store/persistence';

autoSave(useDiagram.subscribe, () => cleanSnapshot(useDiagram.getState()));

// Lets end-to-end tests inspect the diagram. Not included in production builds.
if (import.meta.env.DEV) (window as unknown as { __diagram: typeof useDiagram }).__diagram = useDiagram;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
