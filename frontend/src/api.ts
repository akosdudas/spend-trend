import { invoke } from '@tauri-apps/api/core';
import type {
  AnalysisFilterOptions, AnalysisFilters, AnalysisRow, AppInfo, AppSettings, ApplyRuleResult,
  BankProfile, BulkConversionPreview, BulkEditOperation, CategoryRule, CommittedTransaction,
  GroupAssignment, GroupCatalog, GroupView, HistoricalSummary, ImportPreview,
  OppositePairDetectionResult, RuleMatchCounts, RuleSet, SavedView, SplitPreview,
  StagedDraft, StagedTransaction, YearCategories, YearInfo,
} from './types';

/** Rust wire serialization only; this does not change lifecycle state. */
function serializeTransactions(rows: readonly CommittedTransaction[]): CommittedTransaction[] {
  return rows.map(row => ({
    date: row.date,
    amount: row.amount,
    currency: row.currency,
    type: row.type,
    rawDescription: row.rawDescription,
    category: row.category,
    notes: row.notes,
  }));
}

/** CSV import creates staged rows at the API boundary. */
function stageImportPreview(
  preview: Omit<ImportPreview, 'rows'> & { rows: CommittedTransaction[] },
  profileName: string,
): ImportPreview {
  return {
    ...preview,
    rows: preview.rows.map((row, index) => {
      const sourceDetails = (preview.sourceColumns[index] ?? []).filter(column =>
        !preview.parsedColumns.includes(column.name) && column.value.trim() !== '');
      return {
        ...row,
        ...(sourceDetails.length ? { sourceDetails } : {}),
        sourceProfile: profileName,
      };
    }),
  };
}

export const api = {
  info: () => invoke<AppInfo>('app_info'),
  years: () => invoke<YearInfo[]>('list_years'),
  loadYear: (year: number) => invoke<CommittedTransaction[]>('load_year', { year }),
  saveYear: (year: number, baseRows: CommittedTransaction[], rows: CommittedTransaction[]) =>
    invoke<void>('save_year', { year, baseRows: serializeTransactions(baseRows), rows: serializeTransactions(rows) }),
  commitRows: (rows: CommittedTransaction[]) => invoke<void>('commit_rows', { rows: serializeTransactions(rows) }),
  loadStagedDraft: () => invoke<StagedDraft>('load_staged_draft'),
  saveStagedDraft: (draft: StagedDraft) => invoke<void>('save_staged_draft', { draft }),
  clearStagedDraft: () => invoke<void>('clear_staged_draft'),
  importCsv: async (profileName: string, bytes: number[]) => stageImportPreview(
    await invoke<Omit<ImportPreview, 'rows'> & { rows: CommittedTransaction[] }>('import_csv', { profileName, bytes }),
    profileName,
  ),
  importCsvFile: async (path: string, profileName: string) => stageImportPreview(
    await invoke<Omit<ImportPreview, 'rows'> & { rows: CommittedTransaction[] }>('import_csv_file', { path, profileName }),
    profileName,
  ),
  detectOppositePairs: (rows: StagedTransaction[]) => invoke<OppositePairDetectionResult>(
    'detect_opposite_pairs',
    { rows: serializeTransactions(rows) },
  ),
  suggestImportProfile: (path: string) => invoke<string | null>('suggest_import_profile', { path }),
  chooseImportFiles: () => invoke<string[]>('choose_import_files'),
  profiles: () => invoke<BankProfile[]>('load_profiles'),
  saveProfiles: (profiles: BankProfile[]) => invoke<void>('save_profiles', { profiles }),
  testBankProfile: async (profile: BankProfile, bytes: number[]) => stageImportPreview(
    await invoke<Omit<ImportPreview, 'rows'> & { rows: CommittedTransaction[] }>('test_bank_profile', { profile, bytes }),
    profile.name,
  ),
  rules: () => invoke<RuleSet>('load_rules'),
  saveRules: (rules: CategoryRule[], expectedRevision: string) => invoke<RuleSet>('save_rules', { rules, expectedRevision }),
  deleteRule: (index: number, expectedRevision: string) => invoke<RuleSet>('delete_rule', { index, expectedRevision }),
  groupView: (year: number) => invoke<GroupView>('load_group_editor', { year }),
  globalGroups: () => invoke<GroupCatalog>('load_global_groups'),
  saveGlobalGroups: (names: string[], expectedRevision: string) => invoke<GroupCatalog>('save_global_groups', { names, expectedRevision }),
  assignGroups: (year: number, assignments: GroupAssignment[], expectedCategories: YearCategories, catalogRevision: string) =>
    invoke<GroupView>('assign_groups', { year, assignments, expectedCategories, catalogRevision }),
  addCategory: (year: number, kind: 'income' | 'expense', category: string, expectedCategories: YearCategories) =>
    invoke<GroupView>('add_category', { year, kind, category, expectedCategories }),
  removeCategory: (year: number, kind: 'income' | 'expense', category: string, expectedCategories: YearCategories) =>
    invoke<GroupView>('remove_category', { year, kind, category, expectedCategories }),
  copyPreviousCategories: (year: number, expectedCategories: YearCategories) => invoke<GroupView>('copy_previous_categories', { year, expectedCategories }),
  renameCategory: (year: number, kind: 'income' | 'expense', from: string, to: string, updateMatchingRules: boolean, baseRows: CommittedTransaction[], baseCategories: YearCategories, baseRules: CategoryRule[], baseRulesRevision: string) =>
    invoke<RuleSet>('rename_category', { year, kind, from, to, updateMatchingRules, baseRows: serializeTransactions(baseRows), baseCategories, baseRules, baseRulesRevision }),
  groupSuggestion: (year: number, category: string) => invoke<string | null>('group_suggestion', { year, category }),
  views: () => invoke<SavedView[]>('load_views'),
  saveViews: (views: SavedView[]) => invoke<void>('save_views', { views }),
  settings: () => invoke<AppSettings>('load_settings'),
  saveSettings: (settings: AppSettings) => invoke<void>('save_settings', { settings }),
  analyze: (groupBy: string, filters: AnalysisFilters) => invoke<AnalysisRow[]>('analyze', { groupBy, filters }),
  analysisFilterOptions: () => invoke<AnalysisFilterOptions>('analysis_filter_options'),
  summary: (year: number) => invoke<HistoricalSummary[]>('load_summary', { year }),
  summaryWarnings: (year: number) => invoke<string[]>('summary_warnings', { year }),
  lockYear: (year: number) => invoke<void>('lock_year', { year }),
  unlockYear: (year: number) => invoke<void>('unlock_year', { year }),
  applyRuleToStaged: (pattern: string, kind: CategoryRule['type'], category: string | null, saveRule: boolean, expectedRevision: string, rows: StagedTransaction[]) =>
    invoke<ApplyRuleResult>('apply_rule_to_staged', { pattern, kind, category, saveRule, expectedRevision, rows: serializeTransactions(rows) }),
  countRuleMatches: (year: number, pattern: string, staged: StagedTransaction[]) =>
    invoke<RuleMatchCounts>('count_rule_matches', { year, pattern, staged: serializeTransactions(staged) }),
  rulePatternSuggestion: (description: string) =>
    invoke<string>('rule_pattern_suggestion', { description }),
  splitTransaction: (year: number, baseRows: CommittedTransaction[], rows: CommittedTransaction[], rowIndex: number, splitAmount: string, splitCategory: string) =>
    invoke<CommittedTransaction[]>('split_transaction', { year, baseRows: serializeTransactions(baseRows), rows: serializeTransactions(rows), rowIndex, splitAmount, splitCategory }),
  previewSplitAmount: (originalAmount: string, splitAmount: string) =>
    invoke<SplitPreview>('preview_split_amount', { originalAmount, splitAmount }),
  previewBulkConversion: (rows: CommittedTransaction[], sourceCurrency: string, targetCurrency: string, rate: string, direction: 'multiply' | 'divide', keepOriginalInNotes: boolean) =>
    invoke<BulkConversionPreview[]>('preview_bulk_conversion', { rows: serializeTransactions(rows), sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes }),
  applyBulkEdit: (rows: CommittedTransaction[], indexes: number[], operation: BulkEditOperation) =>
    invoke<CommittedTransaction[]>('apply_bulk_edit', { rows: serializeTransactions(rows), indexes, operation }),
};

export function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
