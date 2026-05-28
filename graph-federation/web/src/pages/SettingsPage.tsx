import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

export function SettingsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const manifestQuery = useQuery({ queryKey: ['manifest'], queryFn: api.getManifest });
  const [org, setOrg] = useState('');
  const [strictProfile, setStrictProfile] = useState(false);
  const [envMapText, setEnvMapText] = useState('{}');

  const saveMutation = useMutation({
    mutationFn: api.saveManifest,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['manifest'] });
      await queryClient.invalidateQueries({ queryKey: ['meta'] });
      window.alert('Settings saved');
    },
  });

  if (manifestQuery.isLoading) return <div className="panel">Loading settings...</div>;
  if (manifestQuery.error || !manifestQuery.data) return <div className="panel error">Failed to load settings.</div>;

  const manifest = manifestQuery.data;
  if (org !== manifest.org && org === '') setOrg(manifest.org);
  if (envMapText === '{}' && Object.keys(manifest.env_map ?? {}).length > 0) {
    setEnvMapText(JSON.stringify(manifest.env_map, null, 2));
  }
  if (!strictProfile && manifest.strict_profile) setStrictProfile(true);

  function handleSave(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    let parsedEnvMap: Record<string, string>;
    try {
      const parsed = JSON.parse(envMapText);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('env_map must be an object');
      }
      parsedEnvMap = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, String(value)]),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      window.alert(`env_map JSON invalid: ${message}`);
      return;
    }

    saveMutation.mutate({
      ...manifest,
      org: org.trim(),
      strict_profile: strictProfile,
      env_map: parsedEnvMap,
    });
  }

  return (
    <section className="stack">
      <form className="panel form-grid" onSubmit={handleSave}>
        <h2>Settings</h2>
        <label>
          <span>org</span>
          <input value={org} onChange={(e) => setOrg(e.target.value)} required />
        </label>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={strictProfile}
            onChange={(e) => setStrictProfile(e.target.checked)}
          />
          <span>strict_profile</span>
        </label>
        <label>
          <span>env_map (JSON)</span>
          <textarea value={envMapText} onChange={(e) => setEnvMapText(e.target.value)} rows={10} />
        </label>
        <div className="form-actions">
          <button type="submit">Save</button>
        </div>
      </form>
    </section>
  );
}
