import { invoke } from '@tauri-apps/api/core';
import type { AnalysisRow, AppInfo, BankProfile, CategoryRule, HistoricalSummary, ParseResult, SavedView, Transaction, YearInfo, GroupMap } from './types';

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
  views: () => invoke<SavedView[]>('load_views'),
  saveViews: (views: SavedView[]) => invoke<void>('save_views', { views }),
  analyze: (groupBy: string) => invoke<AnalysisRow[]>('analyze', { groupBy }),
  summary: (year: number) => invoke<HistoricalSummary[]>('load_summary', { year }),
  summaryWarnings: (year: number) => invoke<string[]>('summary_warnings', { year }),
  closeYear: (year: number) => invoke<void>('close_year', { year }),
  reopenYear: (year: number) => invoke<void>('reopen_year', { year }),
};

export function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
