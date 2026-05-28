import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type ManifestRepoInput } from '../api/client';
import { RepoForm } from '../components/RepoForm';

export function ReposPage(): JSX.Element {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string>();

  const manifestQuery = useQuery({ queryKey: ['manifest'], queryFn: api.getManifest });
  const saveMutation = useMutation({
    mutationFn: api.saveManifest,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['manifest'] });
      await queryClient.invalidateQueries({ queryKey: ['status'] });
      setEditingId(undefined);
    },
  });

  if (manifestQuery.isLoading) return <div className="panel">Loading manifest...</div>;
  if (manifestQuery.error || !manifestQuery.data) return <div className="panel error">Failed to load manifest.</div>;

  const manifest = manifestQuery.data;

  function saveRepos(nextRepos: ManifestRepoInput[]): void {
    saveMutation.mutate({
      ...manifest,
      repos: nextRepos,
    });
  }

  function createRepo(repo: ManifestRepoInput): void {
    if (manifest.repos.some((item) => item.id === repo.id)) {
      window.alert(`Repo id 已存在: ${repo.id}`);
      return;
    }
    saveRepos([...manifest.repos, repo]);
  }

  function updateRepo(repo: ManifestRepoInput): void {
    saveRepos(manifest.repos.map((item) => (item.id === repo.id ? repo : item)));
  }

  function removeRepo(repoId: string): void {
    if (!window.confirm(`Delete repo ${repoId}?`)) return;
    saveRepos(manifest.repos.filter((item) => item.id !== repoId));
  }

  const editingRepo = manifest.repos.find((item) => item.id === editingId);

  return (
    <section className="stack">
      <div className="panel">
        <h2>Repositories</h2>
        <table className="table">
          <thead>
            <tr>
              <th>id</th>
              <th>path</th>
              <th>kind</th>
              <th>languages</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {manifest.repos.map((repo) => (
              <tr key={repo.id}>
                <td>{repo.id}</td>
                <td>{repo.path}</td>
                <td>{repo.kind}</td>
                <td>{repo.languages.join(', ')}</td>
                <td>
                  <button type="button" onClick={() => setEditingId(repo.id)}>
                    Edit
                  </button>
                  <button type="button" onClick={() => removeRepo(repo.id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <RepoForm mode="create" onSubmit={createRepo} />

      {editingRepo ? (
        <RepoForm mode="edit" initial={editingRepo} onSubmit={updateRepo} onCancel={() => setEditingId(undefined)} />
      ) : null}
    </section>
  );
}
