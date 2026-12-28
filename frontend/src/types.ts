export type TransactionType = 'income' | 'expense';
export type RowType = TransactionType | 'skip';
export type RuleType = TransactionType | 'skip';
export interface Transaction { date: string; amount: string; currency: string; type: RowType; rawDescription: string; category: string; notes: string; }
export interface BankProfile { name: string; defaultCurrency: string; currencyColumn?: string | null; delimiter: string; dateColumn: string; dateFormat: string; amountColumn: string; decimalSeparator: ',' | '.'; descriptionColumns: string[]; }
export interface CategoryRule { pattern: string; type: RuleType; category?: string | null; }
export interface ParseError { lineNumber: number; message: string; }
export interface ParseResult { rows: Transaction[]; errors: ParseError[]; }
export interface AppInfo { dataHome: string | null; configured: boolean; pointerFile?: string | null; }
export type GroupMap = Record<string, string>;
export type GroupEditor = Record<string, string[]>;
export interface YearInfo { year: number; state: 'missing' | 'open' | 'summarized'; }
export interface AnalysisRow { label: string; amount: number; currency: string; year: number; }
export interface HistoricalSummary { year: number; type: TransactionType; category: string; currency: string; amount: string; }
export interface SavedView { name: string; width?: 'quarter' | 'half' | 'full'; chart?: 'table' | 'bar' | 'stacked_bar' | 'line' | 'pie'; groupBy?: string[]; measure?: string; filters?: Record<string, unknown>; }
export interface ApplyRuleResult { rows: Transaction[]; rules: CategoryRule[]; }
export interface RuleMatchCounts { staged: number; committed: number; }
