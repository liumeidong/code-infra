import { NavLink, Outlet } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import { Header } from './Header';

interface LayoutProps {
  queryClient: QueryClient;
}

export function Layout({ queryClient }: LayoutProps): JSX.Element {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-title">Federation UI</div>
        <nav className="sidebar-nav">
          <NavLink to="/">Overview</NavLink>
          <NavLink to="/graph">Graph</NavLink>
          <NavLink to="/repos">Repos</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
      </aside>
      <div className="content-shell">
        <Header queryClient={queryClient} />
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
