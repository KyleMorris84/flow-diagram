import { ReactFlowProvider } from '@xyflow/react';
import Canvas from './components/Canvas';
import ExportDialog from './components/ExportDialog';
import Toolbar from './components/Toolbar';

export default function App() {
  return (
    <ReactFlowProvider>
      <div className="app">
        <Canvas />
        <Toolbar />
        <ExportDialog />
      </div>
    </ReactFlowProvider>
  );
}
