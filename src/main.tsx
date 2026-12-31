import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {InventorySchemaProvider} from './context/InventorySchemaContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <InventorySchemaProvider>
    <App />
  </InventorySchemaProvider>
);

