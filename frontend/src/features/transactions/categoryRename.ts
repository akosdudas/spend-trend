type RuleTarget = { type: string; category?: string | null };

export type RenameRuleChoice = 'update' | 'keep' | 'cancel';

export function rulesTargeting<T extends RuleTarget>(rules: T[], type: 'income' | 'expense', category: string): T[] {
  return rules.filter(rule => rule.type === type && rule.category === category);
}

// `null` means cancellation: callers must not invoke the rename operation.
export function updateRulesForRename(choice: RenameRuleChoice): boolean | null {
  if (choice === 'cancel') return null;
  return choice === 'update';
}
