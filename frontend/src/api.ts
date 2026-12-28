import { invoke } from '@tauri-apps/api/core';
import type { AnalysisRow, AppInfo, ApplyRuleResult, BankProfile, CategoryRule, GroupEditor, HistoricalSummary, ParseResult, RuleMatchCounts, SavedView, Transaction, YearInfo, GroupMap } from './types';

export const api = {
  info: () => invoke<AppInfo>('app_info'),
  years: () => invoke<YearInfo[]>('list_years'),
  loadYear: (year: number) => invoke<Transaction[]>('load_year', { year }),
  saveYear: (year: number, rows: Transaction[]) => invoke<void>('save_year', { year, rows }),
  commitRows: (rows: Transaction[]) => invoke<void>('commit_rows', { rows }),
  importCsv: (profileName: string, bytes: number[]) => invoke<ParseResult>('import_csv', { profileName, bytes }),
  profiles: () => invoke<BankProfile[]>('load_profiles'),
  saveProfiles: (profiles: BankProfile[]) => invoke<void>('save_profiles', { profiles }),
  rules: () => invoke<CategoryRule[]>('load_rules'),
  saveRules: (rules: CategoryRule[]) => invoke<void>('save_rules', { rules }),
  groups: () => invoke<GroupMap>('load_groups'),
  saveGroups: (groups: GroupMap) => invoke<void>('save_groups', { groups }),
  groupEditor: () => invoke<GroupEditor>('load_group_editor'),
  saveGroupEditor: (groups: GroupEditor) => invoke<GroupEditor>('save_group_editor', { groups }),
  views: () => invoke<SavedView[]>('load_views'),
  saveViews: (views: SavedView[]) => invoke<void>('save_views', { views }),
  analyze: (groupBy: string) => invoke<AnalysisRow[]>('analyze', { groupBy }),
  summary: (year: number) => invoke<HistoricalSummary[]>('load_summary', { year }),
  summaryWarnings: (year: number) => invoke<string[]>('summary_warnings', { year }),
  closeYear: (year: number) => invoke<void>('close_year', { year }),
  reopenYear: (year: number) => invoke<void>('reopen_year', { year }),
  applyRuleToStaged: (pattern: string, kind: CategoryRule['type'], category: string | null, saveRule: boolean, rows: Transaction[]) =>
    invoke<ApplyRuleResult>('apply_rule_to_staged', { pattern, kind, category, saveRule, rows }),
  countRuleMatches: (year: number, pattern: string, staged: Transaction[]) =>
    invoke<RuleMatchCounts>('count_rule_matches', { year, pattern, staged }),
  rulePatternSuggestion: (description: string) =>
    invoke<string>('rule_pattern_suggestion', { description }),
  splitTransaction: (year: number, rows: Transaction[], rowIndex: number, splitAmount: string, splitCategory: string) =>
    invoke<Transaction[]>('split_transaction', { year, rows, rowIndex, splitAmount, splitCategory }),
};

export function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
