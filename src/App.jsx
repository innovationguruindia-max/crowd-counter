import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppProvider } from './store/useAppStore.jsx';
import ModeSelect from './pages/ModeSelect';
import CameraPage from './pages/Camera';
import History from './pages/History';
import Reports from './pages/Reports';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<ModeSelect />} />
          <Route path="/camera" element={<CameraPage />} />
          <Route path="/history" element={<History />} />
          <Route path="/reports" element={<Reports />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
