export type TransactionType = 'income' | 'expense';
export type RowType = TransactionType | 'skip';
export type RuleType = TransactionType | 'skip';
export interface CommittedTransaction {
  date: string;
  amount: string;
  currency: string;
  type: RowType;
  rawDescription: string;
  category: string;
  notes: string;
}
export interface SplitPreview { splitAmount: string; remainingAmount: string; }
export interface BulkConversionPreview { index: number; amount: string; currency: string; notes: string; }
export type BulkEditOperation =
  | { type: 'assignCategory'; targetType: 'expense' | 'income'; category: string }
  | { type: 'convertCurrency'; sourceCurrency: string; targetCurrency: string; rate: string; direction: 'multiply' | 'divide'; keepOriginalInNotes: boolean }
  | { type: 'split'; splitAmount: string; category: string }
  | { type: 'delete' };
export interface BankProfile { name: string; defaultCurrency: string; currencyColumn?: string | null; delimiter: string; dateColumn: string; dateFormat: string; amountColumn: string; decimalSeparator: ',' | '.'; descriptionColumns: string[]; }
export interface CategoryRule { pattern: string; type: RuleType; category?: string | null; }
export interface RuleSet { rules: CategoryRule[]; revision: string; conflictingPatterns: string[]; }
export interface ParseError { lineNumber: number; message: string; }
export interface SourceColumn { name: string; value: string; }
export interface StagedTransaction extends CommittedTransaction {
  sourceDetails?: SourceColumn[];
  sourceProfile?: string;
  oppositePair?: CommittedTransaction;
}
export interface StagedDraft {
  rows: StagedTransaction[];
  parseErrors: ParseError[];
}
export interface OppositePairDetectionResult {
  rows: CommittedTransaction[];
  pairs: number;
  pairRecords: Array<CommittedTransaction | null>;
}
export interface ImportDuplicateMatch { imported: CommittedTransaction; existing: CommittedTransaction; }
export interface ImportYear { year: number; state: 'missing' | 'open' | 'legacy'; locked: boolean; imported: number; possibleDuplicates: ImportDuplicateMatch[]; }
export interface ImportPreview { rows: StagedTransaction[]; sourceColumns: SourceColumn[][]; parsedColumns: string[]; errors: ParseError[]; years: ImportYear[]; }
export interface ImportStageFile { name: string; preview: ImportPreview; }
export type AppSettings = Record<string, unknown> & { autoSkipOppositePairs?: boolean };
export interface AppInfo { dataHome: string | null; configured: boolean; pointerFile?: string | null; }
export interface YearCategories { income: Record<string, null>; expense: Record<string, string | null>; }
export interface GroupView { categories: YearCategories; mapped: Record<string, string>; used: string[]; incomeUsed: string[]; globalGroups: string[]; catalogRevision: string; }
export interface GroupCatalog { names: string[]; revision: string; references: Record<string, number[]>; }
export interface GroupAssignment { year: number; category: string; group: string; }
export interface YearInfo { year: number; state: 'missing' | 'open' | 'legacy'; locked: boolean; }
export interface AnalysisRow { label: string; amount: number; type: TransactionType; currency: string; year: number; }
export type AnalysisFilterField = 'year' | 'type' | 'category' | 'group' | 'merchant' | 'currency';
export type AnalysisFilters = Partial<Record<AnalysisFilterField, string[]>>;
export type AnalysisFilterOptions = Partial<Record<AnalysisFilterField, string[]>>;
export interface HistoricalSummary { year: number; type: TransactionType; category: string; currency: string; amount: string; }
export interface SavedView { name: string; width?: 'quarter' | 'half' | 'full'; chart?: 'table' | 'bar' | 'stacked_bar' | 'line' | 'pie'; groupBy?: string[]; measure?: string; filters?: Record<string, unknown>; builtIn?: 'spending-by-category'; }
export interface ApplyRuleResult { rows: CommittedTransaction[]; ruleSet: RuleSet; }
export interface RuleMatchCounts { staged: number; committed: number; }
