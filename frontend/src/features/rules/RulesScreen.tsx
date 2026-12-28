import { api } from '../../api';
import type { CategoryRule } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { JsonEditor, PageHeader } from '../../components/common';

export function RulesScreen({ workspace }: {
  workspace: Pick<Workspace, 'rules' | 'setRules' | 'saveConfig'>;
}) {
  const saveRules = (rules: CategoryRule[]) => {
    workspace.setRules(rules);
    void workspace.saveConfig('Rules', rules, api.saveRules);
  };
  return <><PageHeader title="Categorization rules" subtitle="Longest matching description substring wins." actions={<button className="button primary" onClick={() => workspace.setRules([...workspace.rules, { pattern: '', type: 'expense', category: '' }])}>＋ Add rule</button>} /><JsonEditor key={JSON.stringify(workspace.rules)} value={workspace.rules} onSave={saveRules} /></>;
}
