import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { queryErrorMessage } from '../utils/queryError';

function statusBadge(status: string): string {
  if (status === 'ok') return 'badge badge-ok';
  if (status === 'error') return 'badge badge-error';
  return 'badge badge-neutral';
}

export function OverviewPage(): JSX.Element {
  const statusQuery = useQuery({ queryKey: ['status'], queryFn: api.getStatus });
  const metaQuery = useQuery({ queryKey: ['meta'], queryFn: api.getMeta });

  if (statusQuery.isLoading || metaQuery.isLoading) {
    return <div className="panel">Loading...</div>;
  }
  if (statusQuery.error || metaQuery.error || !statusQuery.data || !metaQuery.data) {
    const err = statusQuery.error ?? metaQuery.error;
    return (
      <div className="panel error">
        <div>Failed to load overview data.</div>
        {err ? <pre className="code-box">{queryErrorMessage(err)}</pre> : null}
      </div>
    );
  }

  const status = statusQuery.data;
  const meta = metaQuery.data;

  return (
    <section className="stack">
      {!meta.ready ? (
        <div className="panel warn">
          Federation not initialized. Run init/sync first, then refresh this page.
        </div>
      ) : null}

      <div className="card-grid">
        <div className="panel">
          <h3>Organization</h3>
          <p>{meta.org}</p>
        </div>
        <div className="panel">
          <h3>Repos</h3>
          <p>{status.stats.repoCount}</p>
        </div>
        <div className="panel">
          <h3>Healthy</h3>
          <p>{status.stats.okRepos}</p>
        </div>
        <div className="panel">
          <h3>Last Sync</h3>
          <p>{status.lastSync?.at ?? 'Never'}</p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3>Repo Status</h3>
          <Link to="/graph">Open Graph</Link>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Repo</th>
              <th>Status</th>
              <th>Path</th>
              <th>Last Sync</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {status.repos.map((repo) => (
              <tr key={repo.repoId}>
                <td>{repo.repoId}</td>
                <td>
                  <span className={statusBadge(repo.status)}>{repo.status}</span>
                </td>
                <td>{repo.pathExists ? 'ok' : 'missing'}</td>
                <td>{repo.inLastSync ? 'yes' : 'no'}</td>
                <td>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.sync({ repoId: repo.repoId });
                      await statusQuery.refetch();
                    }}
                  >
                    Sync
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
