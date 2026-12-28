import type { GroupEditor } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';

export function GroupsScreen({ workspace }: {
  workspace: Pick<Workspace, 'groupText' | 'setGroupText' | 'saveGroupEditor' | 'setError' | 'groups'>;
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
    <PageHeader title="Category groups" subtitle="Map expense categories into analysis groups. Unmapped categories appear as Rest." />
    <section className="panel"><label className="editor-label">Group-first JSON<textarea className="json-editor" value={workspace.groupText} onChange={event => workspace.setGroupText(event.target.value)} spellCheck={false} /></label><div className="form-footer"><span>Stored as config/category-groups.json</span><button className="button primary" onClick={save}>Save groups</button></div></section>
    <section className="panel"><h2>Current groups</h2><div className="group-chips">{Object.entries(workspace.groups).map(([group, categories]) => <div className="group-card" key={group}><strong>{group}</strong><p>{categories.join(', ') || 'No categories'}</p><small>{categories.length} categories</small></div>)}</div></section>
  </>;
}
