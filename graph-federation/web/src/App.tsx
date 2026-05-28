import { Navigate, Route, Routes } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { OverviewPage } from './pages/OverviewPage';
import { GraphPage } from './pages/GraphPage';
import { ReposPage } from './pages/ReposPage';
import { SettingsPage } from './pages/SettingsPage';

interface AppProps {
  queryClient: QueryClient;
}

export default function App({ queryClient }: AppProps): JSX.Element {
  return (
    <Routes>
      <Route element={<Layout queryClient={queryClient} />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/graph" element={<GraphPage />} />
        <Route path="/repos" element={<ReposPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
