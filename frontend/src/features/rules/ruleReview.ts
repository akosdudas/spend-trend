import type { CategoryRule, RuleType } from '../../types';

export interface IndexedRule { index: number; rule: CategoryRule; }
export type RuleDeleteChoice = 'confirm' | 'cancel';

export function indexedRulesOfType(rules: CategoryRule[], type: RuleType): IndexedRule[] {
  return rules.flatMap((rule, index) => rule.type === type ? [{ index, rule }] : []);
}

export function runRuleDeleteChoice(choice: RuleDeleteChoice, onConfirm: () => void): void {
  if (choice === 'confirm') onConfirm();
}

export async function commitRuleDeletion(
  remove: () => Promise<boolean>,
  onDeleted: () => void,
): Promise<boolean> {
  const saved = await remove();
  if (saved) onDeleted();
  return saved;
}
