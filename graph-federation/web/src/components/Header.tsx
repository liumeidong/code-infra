import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

interface HeaderProps {
  queryClient: QueryClient;
}

export function Header({ queryClient }: HeaderProps): JSX.Element {
  async function handleRefresh(): Promise<void> {
    await queryClient.invalidateQueries();
  }

  async function handleSyncAll(): Promise<void> {
    try {
      const result = await api.sync();
      await queryClient.invalidateQueries();
      window.alert(`Sync 完成: ${JSON.stringify(result)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      window.alert(`Sync 失败: ${message}`);
    }
  }

  return (
    <header className="topbar">
      <h1>Graph Federation</h1>
      <div className="topbar-actions">
        <button type="button" onClick={handleRefresh}>
          Refresh
        </button>
        <button type="button" onClick={handleSyncAll}>
          Sync All
        </button>
      </div>
    </header>
  );
}
