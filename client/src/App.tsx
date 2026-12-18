import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { warmBackend } from './lib/api';
import { LandingPage } from './pages/LandingPage';
import { MeetMainStagePage } from './pages/MeetMainStagePage';
import { MeetSidePanelPage } from './pages/MeetSidePanelPage';
import { StudentJoinPage } from './pages/StudentJoinPage';

export function App() {
  useEffect(() => {
    warmBackend();
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/meet/side-panel" element={<MeetSidePanelPage />} />
        <Route path="/meet/main-stage" element={<MeetMainStagePage />} />
        <Route path="/join" element={<StudentJoinPage />} />
        <Route path="/join/:roomCode" element={<StudentJoinPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
