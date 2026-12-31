import { useState } from 'react';
import type { Workspace } from '../../app/useWorkspace';
import { sortAlphabetically } from '../../utils/sortAlphabetically';

export function GlobalGroups({ workspace }: {
  workspace: Pick<Workspace, 'globalGroups' | 'years' | 'saveGlobalGroups'>;
}) {
  const [draft, setDraft] = useState('');
  const storedNames = workspace.globalGroups.names;
  const names = sortAlphabetically(storedNames);

  const add = () => {
    const name = draft.trim();
    if (!name || storedNames.includes(name)) return;
    void workspace.saveGlobalGroups([...storedNames, name]);
    setDraft('');
  };

  const remove = (name: string) => {
    void workspace.saveGlobalGroups(storedNames.filter(item => item !== name));
  };

  return <section className="panel">
    <div className="panel-title">
      <div><h2>Expense groups</h2><p>Global names shared by yearly category maps. Adding or removing a name never changes a year's assignments.</p></div>
    </div>
    {names.length ? <div className="global-group-list">
      {names.map(name => {
        const years = workspace.globalGroups.references[name] ?? [];
        const states = years.map(year => {
          const info = workspace.years.find(item => item.year === year);
          const labels = [info?.state === 'legacy' ? 'legacy' : '', info?.locked ? 'locked' : ''].filter(Boolean);
          return `${year}${labels.length ? ` (${labels.join(', ')})` : ''}`;
        });
        return <div className="global-group-row" key={name}>
          <strong>{name}</strong>
          {years.length
            ? <span className="muted">Referenced in {states.join(', ')}. Reassign its categories in those years before removing it.</span>
            : <span className="muted">Not assigned in any year.</span>}
          <button className="icon-button danger" aria-label={`Remove global group ${name}`} disabled={years.length > 0} title={years.length ? `Referenced in ${states.join(', ')}; reassign categories first` : 'Remove group'} onClick={() => remove(name)}>×</button>
        </div>;
      })}
    </div> : <p className="muted">No global groups yet.</p>}
    <div className="category-draft">
      <input aria-label="New global expense group" placeholder="New group name" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') add(); }} />
      <button className="button secondary" disabled={!draft.trim() || storedNames.includes(draft.trim())} onClick={add}>Add group</button>
    </div>
    <p className="settings-note">To replace a group, add its replacement and explicitly reassign categories in each affected year. Locked years must be unlocked first.</p>
  </section>;
}
