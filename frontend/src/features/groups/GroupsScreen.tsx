import type { GroupEditor } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';

export function GroupsScreen({ workspace }: {
  workspace: Pick<Workspace, 'year' | 'years' | 'locked' | 'selectYear' | 'groupText' | 'setGroupText' | 'saveGroupEditor' | 'setError' | 'groups'>;
}) {
  const save = () => {
    try {
      const editorValue = JSON.parse(workspace.groupText) as GroupEditor;
      void workspace.saveGroupEditor(editorValue);
    } catch (cause) {
      workspace.setError(`Invalid JSON: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };
  return <>
    <PageHeader title="Category groups" subtitle={`Map ${workspace.year}'s expense categories into analysis groups. Unmapped categories appear as Rest.${workspace.locked ? ' This year is locked and read-only.' : ''}`} actions={<select className="year-select" value={workspace.year} onChange={event => void workspace.selectYear(Number(event.target.value))}><option value={workspace.year}>{workspace.year}</option>{workspace.years.filter(item => item.year !== workspace.year).map(item => <option key={item.year} value={item.year}>{item.year}</option>)}</select>} />
    <section className="panel"><label className="editor-label">Group-first JSON<textarea className="json-editor" value={workspace.groupText} readOnly={workspace.locked} onChange={event => workspace.setGroupText(event.target.value)} spellCheck={false} /></label><div className="form-footer"><span>Stored as data/{workspace.year}/groups.json</span><button className="button primary" disabled={workspace.locked} onClick={save}>Save groups</button></div></section>
    <section className="panel"><h2>Current groups</h2><div className="group-chips">{Object.entries(workspace.groups).map(([group, categories]) => <div className="group-card" key={group}><strong>{group}</strong><p>{categories.join(', ') || 'No categories'}</p><small>{categories.length} categories</small></div>)}</div></section>
  </>;
}
