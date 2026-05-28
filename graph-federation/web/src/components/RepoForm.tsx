import { useMemo, useState } from 'react';
import type { ManifestRepoInput, RepoKind } from '../api/client';

interface RepoFormProps {
  mode: 'create' | 'edit';
  initial?: ManifestRepoInput;
  onSubmit: (repo: ManifestRepoInput) => void;
  onCancel?: () => void;
}

const KIND_OPTIONS: RepoKind[] = ['frontend', 'backend', 'infra'];

export function RepoForm({ mode, initial, onSubmit, onCancel }: RepoFormProps): JSX.Element {
  const [id, setId] = useState(initial?.id ?? '');
  const [path, setPath] = useState(initial?.path ?? '');
  const [kind, setKind] = useState<RepoKind>(initial?.kind ?? 'backend');
  const [languages, setLanguages] = useState((initial?.languages ?? []).join(','));
  const [codegraph, setCodegraph] = useState(initial?.codegraph ?? true);
  const [profileOverride, setProfileOverride] = useState(initial?.profile_override ?? '');

  const title = useMemo(() => (mode === 'create' ? 'Add Repo' : `Edit Repo: ${initial?.id}`), [mode, initial?.id]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsedLanguages = languages
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    onSubmit({
      id: id.trim(),
      path: path.trim(),
      kind,
      languages: parsedLanguages,
      codegraph,
      profile_override: profileOverride.trim() || undefined,
    });
  }

  return (
    <form className="panel form-grid" onSubmit={handleSubmit}>
      <h3>{title}</h3>
      <label>
        <span>id</span>
        <input value={id} onChange={(e) => setId(e.target.value)} required disabled={mode === 'edit'} />
      </label>
      <label>
        <span>path</span>
        <input value={path} onChange={(e) => setPath(e.target.value)} required />
      </label>
      <label>
        <span>kind</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as RepoKind)}>
          {KIND_OPTIONS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>languages (comma)</span>
        <input value={languages} onChange={(e) => setLanguages(e.target.value)} />
      </label>
      <label>
        <span>profile_override</span>
        <input value={profileOverride} onChange={(e) => setProfileOverride(e.target.value)} />
      </label>
      <label className="inline-check">
        <input type="checkbox" checked={codegraph} onChange={(e) => setCodegraph(e.target.checked)} />
        <span>Enable codegraph</span>
      </label>
      <div className="form-actions">
        <button type="submit">{mode === 'create' ? 'Add' : 'Save'}</button>
        {onCancel ? (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
