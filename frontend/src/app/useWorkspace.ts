import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api';
import type {
  AnalysisFilterOptions, AnalysisFilters, AnalysisRow, AppInfo, BankProfile, CategoryRule, GroupCatalog, GroupView, ImportPreview,
  AppSettings, BulkConversionPreview, BulkEditOperation, ImportStageFile, SavedView,
  StagedTransaction, CommittedTransaction, YearInfo,
} from '../types';
import { toCommittedTransactions } from '../utils/transactionConversion.ts';
import { partitionSelectedRows } from '../utils/stagedSelection.ts';
import { useStagedDraft } from './useStagedDraft.ts';

export type ChartType = NonNullable<SavedView['chart']>;

const emptyGroups: GroupView = {
  categories: { income: {}, expense: {} }, mapped: {}, used: [], incomeUsed: [], globalGroups: [], catalogRevision: '',
};
const emptyGroupCatalog: GroupCatalog = { names: [], revision: '', references: {} };

// Keep the requested year when it has data; otherwise fall back to the newest year that does.
function pickYear(requested: number, years: YearInfo[]): number {
  if (years.some(item => item.year === requested) || years.length === 0) return requested;
  return Math.max(...years.map(item => item.year));
}

const defaultDashboardView: SavedView = {
  name: 'Spending by category', width: 'full', chart: 'bar', groupBy: ['category'],
  measure: 'sum', filters: { type: ['expense'] }, builtIn: 'spending-by-category',
};
const analysisFilterFields = ['year', 'type', 'category', 'group', 'merchant', 'currency'] as const;

function parseAnalysisFilters(value: unknown): AnalysisFilters {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const filters: AnalysisFilters = {};
  for (const field of analysisFilterFields) {
    const raw = source[field];
    const values = Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string')
      : typeof raw === 'string' ? [raw] : [];
    if (values.length) {
      filters[field] = field === 'year'
        ? values.map(item => item === 'current' ? String(new Date().getFullYear()) : item)
        : values;
    }
  }
  return filters;
}

function dashboardViewFromViews(views: SavedView[]): SavedView {
  const saved = views.find(view => view.builtIn === 'spending-by-category');
  if (!saved) return defaultDashboardView;
  const chartTypes: ChartType[] = ['table', 'bar', 'stacked_bar', 'line', 'pie'];
  const groupBy = saved.groupBy?.filter((item): item is string => typeof item === 'string').slice(0, 1) ?? [];
  return {
    ...defaultDashboardView,
    ...saved,
    name: saved.name.trim() ? saved.name : defaultDashboardView.name,
    chart: chartTypes.includes(saved.chart as ChartType) ? saved.chart as ChartType : defaultDashboardView.chart,
    groupBy: groupBy.length ? groupBy : defaultDashboardView.groupBy,
    filters: parseAnalysisFilters(saved.filters),
  } as SavedView;
}

export function useWorkspace() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [years, setYears] = useState<YearInfo[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState<CommittedTransaction[]>([]);
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [settings, setSettings] = useState<AppSettings>({});
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [rulesRevision, setRulesRevision] = useState('');
  const [ruleConflicts, setRuleConflicts] = useState<string[]>([]);
  const [groups, setGroups] = useState<GroupView>(emptyGroups);
  const [globalGroups, setGlobalGroups] = useState<GroupCatalog>(emptyGroupCatalog);
  const [views, setViews] = useState<SavedView[]>([]);
  const [editingViewIndex, setEditingViewIndex] = useState<number | null>(null);
  const [editingDashboardView, setEditingDashboardView] = useState(false);
  const [dashboardView, setDashboardView] = useState<SavedView>(defaultDashboardView);
  const [analysis, setAnalysis] = useState<AnalysisRow[]>([]);
  const [dashboardSpending, setDashboardSpending] = useState<AnalysisRow[]>([]);
  const [analysisFilterOptions, setAnalysisFilterOptions] = useState<AnalysisFilterOptions>({});
  const [groupBy, setGroupBy] = useState('category');
  const [analysisFilters, setAnalysisFilters] = useState<AnalysisFilters>({});
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const {
    staged, parseErrors, ready: stagedReady, setStaged, setParseErrors, replaceStaged,
    clear: clearStaged, flush: flushStaged, ensureLoaded: ensureStagedLoaded, reset: resetStaged,
  } = useStagedDraft(setError);

  const yearRef = useRef(year);
  yearRef.current = year;
  const groupByRef = useRef(groupBy);
  groupByRef.current = groupBy;
  const analysisFiltersRef = useRef(analysisFilters);
  analysisFiltersRef.current = analysisFilters;
  // The rows as last read from or written to disk; the backend refuses to overwrite anything else.
  const savedRows = useRef<CommittedTransaction[]>([]);
  const saveQueue = useRef(Promise.resolve());
  const saveGeneration = useRef(0);

  const loadRows = useCallback(async (selectedYear: number) => {
    await saveQueue.current;
    let loaded: CommittedTransaction[] = [];
    try {
      loaded = await api.loadYear(selectedYear);
    } finally {
      savedRows.current = loaded;
      setRows(loaded);
    }
  }, []);

  const loadGroups = useCallback(async (selectedYear: number) => {
    const [nextGroups, nextCatalog] = await Promise.all([api.groupView(selectedYear), api.globalGroups()]);
    setGroups(nextGroups);
    setGlobalGroups(nextCatalog);
  }, []);

  const refresh = useCallback(async (selectedYear?: number) => {
    setBusy(true);
    setError('');
    try {
      const appInfo = await api.info();
      if (!appInfo.configured) {
        resetStaged();
        setInfo(appInfo);
        setYears([]);
        setRows([]);
        setSettings({});
        setRules([]);
        setRulesRevision('');
        setRuleConflicts([]);
        setViews([]);
        setDashboardSpending([]);
        setDashboardView(defaultDashboardView);
        return;
      }
      await ensureStagedLoaded();
      const nextYears = await api.years();
      const chosenYear = pickYear(selectedYear ?? yearRef.current, nextYears);
      setInfo(appInfo);
      setYears(nextYears);
      setYear(chosenYear);
      await loadRows(chosenYear);
      const [nextProfiles, nextRuleSet, nextViews] = await Promise.all([
        api.profiles(), api.rules(), api.views(),
      ]);
      const nextDashboardView = dashboardViewFromViews(nextViews);
      await loadGroups(chosenYear);
      setProfiles(nextProfiles);
      setRules(nextRuleSet.rules);
      setRulesRevision(nextRuleSet.revision);
      setRuleConflicts(nextRuleSet.conflictingPatterns);
      setViews(nextViews);
      setDashboardView(nextDashboardView);
      const options = await api.analysisFilterOptions();
      setAnalysisFilterOptions(options);
      const [builderResults, spendingResults] = await Promise.all([
        api.analyze(groupByRef.current, analysisFiltersRef.current),
        api.analyze(nextDashboardView.groupBy?.[0] ?? 'category', parseAnalysisFilters(nextDashboardView.filters)),
      ]);
      setAnalysis(builderResults);
      setDashboardSpending(spendingResults);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, [ensureStagedLoaded, loadGroups, loadRows, resetStaged]);

  useEffect(() => { void refresh(); }, [refresh]);

  const runAnalysis = useCallback(async (dimension = groupBy, filters = analysisFilters) => {
    setBusy(true);
    setError('');
    try {
      setAnalysis(await api.analyze(dimension, filters));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, [analysisFilters, groupBy]);

  const selectYear = async (selectedYear: number) => {
    setYear(selectedYear);
    try {
      await loadRows(selectedYear);
      await loadGroups(selectedYear);
    } catch (cause) {
      await loadGroups(selectedYear).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const persistRows = (next: CommittedTransaction[]): Promise<boolean> => {
    setRows(next);
    setError('');
    const targetYear = year;
    const generation = saveGeneration.current;
    let saved = true;
    saveQueue.current = saveQueue.current.then(async () => {
      // A failed save reloads from disk, so saves queued before it are stale.
      if (generation !== saveGeneration.current) {
        saved = false;
        return;
      }
      try {
        await api.saveYear(targetYear, savedRows.current, next);
        savedRows.current = next.filter(row => Number(row.date.slice(0, 4)) === targetYear);
        await loadGroups(targetYear);
      } catch (cause) {
        saved = false;
        saveGeneration.current += 1;
        setError(errorText(cause));
        try {
          savedRows.current = await api.loadYear(targetYear);
          setRows(savedRows.current);
          setYears(await api.years());
        } catch (reloadCause) {
          savedRows.current = [];
          setRows([]);
          setError(errorText(reloadCause));
        }
      }
    });
    return saveQueue.current.then(() => saved);
  };

  const updateRow = (index: number, patch: Partial<CommittedTransaction>) => {
    setRows(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  const updateStagedRow = (index: number, patch: Partial<CommittedTransaction>) => {
    setStaged(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  const previewImport = async (file: File, bankProfile: string): Promise<ImportPreview> =>
    api.importCsv(bankProfile, Array.from(new Uint8Array(await file.arrayBuffer())));

  const previewImportPath = (path: string, bankProfile: string): Promise<ImportPreview> =>
    api.importCsvFile(path, bankProfile);

  const suggestImportProfile = (path: string): Promise<string | null> =>
    api.suggestImportProfile(path);

  const stageImports = async (files: ImportStageFile[]): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await ensureStagedLoaded();
      const added: StagedTransaction[] = files.flatMap(({ preview }) => preview.rows);
      const detected = await api.detectOppositePairs(added);
      const rows = detected.rows.map((row, index) => {
        const oppositePair = detected.pairRecords[index];
        return {
          ...added[index],
          ...row,
          ...(oppositePair ? { oppositePair } : {}),
        };
      });
      const problems = files.flatMap(({ name, preview }) =>
        preview.errors.map(issue => ({ ...issue, message: `${name}: ${issue.message}` })));
      setStaged(current => [...current, ...rows]);
      setParseErrors(current => [...current, ...problems]);
      await flushStaged();
      if (detected.pairs > 0) {
        setNotice(`Marked ${detected.pairs * 2} rows as Skip in ${detected.pairs} possible opposite pair${detected.pairs === 1 ? '' : 's'}. Review them in Staged before committing.`);
      }
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const testBankProfile = (profile: BankProfile, bytes: number[]): Promise<ImportPreview> =>
    api.testBankProfile(profile, bytes);

  const saveProfiles = async (nextProfiles: BankProfile[]): Promise<boolean> => {
    setError('');
    setNotice('');
    try {
      await api.saveProfiles(nextProfiles);
      setProfiles(nextProfiles);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const loadSettings = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      setSettings(await api.settings());
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const saveSettings = async (nextSettings: AppSettings): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await api.saveSettings(nextSettings);
      setSettings(nextSettings);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const commitStaged = async (indexes?: number[]): Promise<boolean> => {
    if (!stagedReady) return false;
    const selected = new Set(indexes ?? staged.map((_, index) => index));
    const { selectedIndexes, selectedRows, remainingRows } = partitionSelectedRows(staged, selected);
    if (selectedIndexes.length === 0) return false;
    setBusy(true);
    setError('');
    try {
      await flushStaged();
      await api.commitRows(toCommittedTransactions(selectedRows));
      // Parse errors still belong to the review queue until that queue is cleared.
      replaceStaged(remainingRows, remainingRows.length === 0 ? [] : parseErrors);
      await flushStaged();
      await refresh(year);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyRule = async (rule: CategoryRule, saveRule: boolean): Promise<boolean> => {
    if (!stagedReady) return false;
    setError('');
    try {
      const result = await api.applyRuleToStaged(
        rule.pattern,
        rule.type,
        rule.category ?? null,
        saveRule,
        rulesRevision,
        staged,
      );
      replaceStaged(result.rows.map((row, index) => ({ ...staged[index], ...row })), parseErrors);
      await flushStaged();
      setRules(result.ruleSet.rules);
      setRulesRevision(result.ruleSet.revision);
      setRuleConflicts(result.ruleSet.conflictingPatterns);
      return true;
    } catch (cause) {
      try {
        const current = await api.rules();
        setRules(current.rules);
        setRulesRevision(current.revision);
        setRuleConflicts(current.conflictingPatterns);
      } catch { /* Keep the original make-a-rule error visible. */ }
      setError(errorText(cause));
      return false;
    }
  };

  const countRuleMatches = useCallback((pattern: string) =>
    api.countRuleMatches(year, pattern, staged), [year, staged]);

  const suggestRulePattern = useCallback((description: string) =>
    api.rulePatternSuggestion(description), []);

  const splitRow = async (rowIndex: number, splitAmount: string, splitCategory: string): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await saveQueue.current;
      const updated = await api.splitTransaction(year, savedRows.current, rows, rowIndex, splitAmount, splitCategory);
      savedRows.current = updated;
      setRows(updated);
      await loadGroups(year);
      return true;
    } catch (cause) {
      await loadRows(year).catch(() => undefined);
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const previewSplitAmount = useCallback((originalAmount: string, splitAmount: string) =>
    api.previewSplitAmount(originalAmount, splitAmount), []);

  const previewBulkConversion = useCallback((conversionRows: CommittedTransaction[], sourceCurrency: string, targetCurrency: string, rate: string, direction: 'multiply' | 'divide', keepOriginalInNotes: boolean): Promise<BulkConversionPreview[]> =>
    api.previewBulkConversion(conversionRows, sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes), []);

  const applyBulkEdit = useCallback((sourceRows: CommittedTransaction[], indexes: number[], operation: BulkEditOperation): Promise<CommittedTransaction[]> =>
    api.applyBulkEdit(sourceRows, indexes, operation), []);

  // Groups tab: edits here write straight to the year's map.
  const assignGroup = async (category: string, group: string) => {
    setError('');
    setNotice('');
    try {
      setGroups(await api.assignGroups(year, [{ year, category, group }], groups.categories, globalGroups.revision));
      await loadGroups(year);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const addCategory = async (kind: 'income' | 'expense', category: string) => {
    setError('');
    setNotice('');
    try {
      setGroups(await api.addCategory(year, kind, category, groups.categories));
      await loadGroups(year);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const removeCategory = async (category: string, kind: 'income' | 'expense' = 'expense') => {
    setError('');
    setNotice('');
    try {
      setGroups(await api.removeCategory(year, kind, category, groups.categories));
      await loadGroups(year);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const copyPreviousCategories = async () => {
    setError('');
    setNotice('');
    const before = Object.keys(groups.categories.income).length + Object.keys(groups.categories.expense).length;
    try {
      const next = await api.copyPreviousCategories(year, groups.categories);
      setGroups(next);
      await loadGroups(year);
      setNotice(`Copied ${Object.keys(next.categories.income).length + Object.keys(next.categories.expense).length - before} categories into ${year}`);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const renameCategory = async (kind: 'income' | 'expense', from: string, to: string, updateMatchingRules: boolean) => {
    setError('');
    setNotice('');
    try {
      await saveQueue.current;
      const nextRuleSet = await api.renameCategory(
        year,
        kind,
        from,
        to,
        updateMatchingRules,
        savedRows.current,
        groups.categories,
        rules,
        rulesRevision,
      );
      setRules(nextRuleSet.rules);
      setRulesRevision(nextRuleSet.revision);
      setRuleConflicts(nextRuleSet.conflictingPatterns);
      await loadRows(year);
      await loadGroups(year);
    } catch (cause) {
      await loadRows(year).catch(() => undefined);
      await loadGroups(year).catch(() => undefined);
      try {
        const current = await api.rules();
        setRules(current.rules);
        setRulesRevision(current.revision);
        setRuleConflicts(current.conflictingPatterns);
      } catch { /* Keep the original category-rename error visible. */ }
      setError(errorText(cause));
    }
  };

  const deleteRule = async (index: number, expectedRevision = rulesRevision): Promise<boolean> => {
    setError('');
    setNotice('');
    try {
      const next = await api.deleteRule(index, expectedRevision);
      setRules(next.rules);
      setRulesRevision(next.revision);
      setRuleConflicts(next.conflictingPatterns);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const saveGlobalGroups = async (names: string[]) => {
    setError('');
    setNotice('');
    try {
      const saved = await api.saveGlobalGroups(names, globalGroups.revision);
      setGlobalGroups(saved);
      setGroups(current => ({ ...current, globalGroups: saved.names, catalogRevision: saved.revision }));
    } catch (cause) {
      try {
        const current = await api.globalGroups();
        setGlobalGroups(current);
        setGroups(groupView => ({ ...groupView, globalGroups: current.names, catalogRevision: current.revision }));
      } catch { /* Keep the original save error visible. */ }
      setError(errorText(cause));
    }
  };

  const saveView = async (view: SavedView, replaceIndex: number | null = editingViewIndex) => {
    const index = replaceIndex ?? views.length;
    const next = [...views];
    if (replaceIndex === null) next.push(view);
    else next[index] = view;
    setError('');
    setNotice('');
    try {
      await api.saveViews(next);
      setViews(next);
      setEditingViewIndex(index);
      setEditingDashboardView(false);
      setNotice(replaceIndex === null ? 'View saved' : 'View updated');
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const saveDashboardView = async (view: SavedView) => {
    const dashboardView = { ...view, builtIn: 'spending-by-category' as const };
    const existingIndex = views.findIndex(item => item.builtIn === 'spending-by-category');
    const next = [...views];
    if (existingIndex < 0) next.unshift(dashboardView);
    else next[existingIndex] = dashboardView;
    setError('');
    setNotice('');
    try {
      await api.saveViews(next);
      setViews(next);
      setDashboardView(dashboardView);
      setNotice('Dashboard visualization updated');
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
    try {
      setDashboardSpending(await api.analyze(dashboardView.groupBy?.[0] ?? 'category', parseAnalysisFilters(dashboardView.filters)));
    } catch (cause) {
      setError(errorText(cause));
    }
    return true;
  };

  const lockYear = async () => {
    setError('');
    try {
      await api.lockYear(year);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const unlockYear = async () => {
    setError('');
    try {
      await api.unlockYear(year);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const addNextYear = async () => {
    setBusy(true);
    setError('');
    try {
      await saveQueue.current;
      const existingYears = await api.years();
      const nextYear = Math.max(...existingYears.map(item => item.year)) + 1;
      await api.saveYear(nextYear, [], []);
      await refresh(nextYear);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const selected = years.find(item => item.year === year);
  const locked = selected?.locked ?? false;
  const legacy = selected?.state === 'legacy';

  const needsAttention = useMemo(
    () => rows.filter(row => !row.category.trim()).length
      + staged.filter(row => row.type !== 'skip' && !row.category.trim()).length,
    [rows, staged],
  );

  return {
    info, years, year, locked, legacy, rows, staged, stagedReady, parseErrors, profiles, settings, rules, rulesRevision, ruleConflicts, groups, globalGroups, views, editingViewIndex, editingDashboardView,
    analysis, dashboardSpending, dashboardView, analysisFilters, analysisFilterOptions, groupBy, chartType, busy, error, notice, needsAttention,
    setYear, setRows, setStaged, setParseErrors, setProfiles, setGroups,
    setViews, setGroupBy, setAnalysisFilters, setAnalysisFilterOptions, setChartType, setEditingViewIndex, setEditingDashboardView, setError, setNotice,
    refresh, runAnalysis, selectYear, persistRows, updateRow, updateStagedRow, previewImport, previewImportPath, suggestImportProfile, chooseImportFiles: api.chooseImportFiles, stageImports, clearStaged, flushStaged,
    testBankProfile, saveProfiles, loadSettings, saveSettings, commitStaged, applyRule, countRuleMatches, suggestRulePattern, splitRow, previewSplitAmount, previewBulkConversion, applyBulkEdit,
    assignGroup, addCategory, removeCategory, copyPreviousCategories, renameCategory, deleteRule, saveGlobalGroups, saveView, saveDashboardView, lockYear, unlockYear, addNextYear,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
