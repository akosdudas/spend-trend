import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api';
import type {
  AnalysisFilterOptions, AnalysisFilters, AnalysisRow, AppInfo, BankProfile, CategoryRule, GroupCatalog, GroupView, ImportPreview,
  ParseError, SavedView, Transaction, YearInfo,
} from '../types';

export type ChartType = NonNullable<SavedView['chart']>;

const emptyGroups: GroupView = { mapped: {}, used: [], globalGroups: [], catalogRevision: '' };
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
  const [rows, setRows] = useState<Transaction[]>([]);
  const [staged, setStaged] = useState<Transaction[]>([]);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [rulesRevision, setRulesRevision] = useState('');
  const [groups, setGroups] = useState<GroupView>(emptyGroups);
  const [globalGroups, setGlobalGroups] = useState<GroupCatalog>(emptyGroupCatalog);
  const [views, setViews] = useState<SavedView[]>([]);
  const [editingViewIndex, setEditingViewIndex] = useState<number | null>(null);
  const [editingDashboardView, setEditingDashboardView] = useState(false);
  const [dashboardView, setDashboardView] = useState<SavedView>(defaultDashboardView);
  const [analysis, setAnalysis] = useState<AnalysisRow[]>([]);
  const [dashboardSpending, setDashboardSpending] = useState<AnalysisRow[]>([]);
  const [analysisFilterOptions, setAnalysisFilterOptions] = useState<AnalysisFilterOptions>({});
  const [profileName, setProfileName] = useState('');
  const [profileTest, setProfileTest] = useState<ImportPreview | null>(null);
  const [groupBy, setGroupBy] = useState('category');
  const [analysisFilters, setAnalysisFilters] = useState<AnalysisFilters>({});
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const yearRef = useRef(year);
  yearRef.current = year;
  const groupByRef = useRef(groupBy);
  groupByRef.current = groupBy;
  const analysisFiltersRef = useRef(analysisFilters);
  analysisFiltersRef.current = analysisFilters;
  // The rows as last read from or written to disk; the backend refuses to overwrite anything else.
  const savedRows = useRef<Transaction[]>([]);
  const saveQueue = useRef(Promise.resolve());
  const saveGeneration = useRef(0);

  const loadRows = useCallback(async (selectedYear: number) => {
    await saveQueue.current;
    let loaded: Transaction[] = [];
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
        setInfo(appInfo);
        setYears([]);
        setRows([]);
        setRules([]);
        setRulesRevision('');
        setViews([]);
        setDashboardSpending([]);
        setDashboardView(defaultDashboardView);
        return;
      }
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
      setViews(nextViews);
      setDashboardView(nextDashboardView);
      setProfileName(nextProfiles[0]?.name ?? '');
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
  }, [loadGroups, loadRows]);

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

  const persistRows = (next: Transaction[]) => {
    setRows(next);
    setError('');
    const targetYear = year;
    const generation = saveGeneration.current;
    saveQueue.current = saveQueue.current.then(async () => {
      // A failed save reloads from disk, so saves queued before it are stale.
      if (generation !== saveGeneration.current) return;
      try {
        await api.saveYear(targetYear, savedRows.current, next);
        savedRows.current = next.filter(row => Number(row.date.slice(0, 4)) === targetYear);
        await loadGroups(targetYear);
        setNotice('Saved');
      } catch (cause) {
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
    return saveQueue.current;
  };

  const updateRow = (index: number, patch: Partial<Transaction>) => {
    setRows(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  const updateStagedRow = (index: number, patch: Partial<Transaction>) => {
    setStaged(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  const previewImport = async (file: File, bankProfile: string): Promise<ImportPreview> =>
    api.importCsv(bankProfile, Array.from(new Uint8Array(await file.arrayBuffer())));

  const previewImportPath = (path: string, bankProfile: string): Promise<ImportPreview> =>
    api.importCsvFile(path, bankProfile);

  const suggestImportProfile = (path: string): Promise<string | null> =>
    api.suggestImportProfile(path);

  const stageImports = (files: Array<{ name: string; preview: ImportPreview }>) => {
    const added = files.flatMap(({ preview }) => preview.rows);
    const problems = files.flatMap(({ name, preview }) =>
      preview.errors.map(issue => ({ ...issue, message: `${name}: ${issue.message}` })));
    const categorised = added.filter(row => row.type !== 'skip' && row.category.trim() !== '').length;
    const skipped = added.filter(row => row.type === 'skip').length;
    const uncategorised = added.length - categorised - skipped;
    const noRules = rules.length === 0 ? ' No categorisation rules are saved yet (Rules tab).' : '';
    setStaged(current => [...current, ...added]);
    setParseErrors(current => [...current, ...problems]);
    setNotice(`${added.length} rows staged: ${categorised} categorised by rules, ${uncategorised} need a category, ${skipped} skipped.${noRules}`);
  };

  const testProfile = async (file?: File) => {
    if (!file || !profileName) {
      setError('Choose a sample CSV and a bank profile first.');
      return;
    }
    setError('');
    try {
      setProfileTest(await previewImport(file, profileName));
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const commitStaged = async () => {
    setBusy(true);
    setError('');
    try {
      await api.commitRows(staged);
      setStaged([]);
      setParseErrors([]);
      setNotice('Import committed');
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const applyRule = async (rule: CategoryRule, saveRule: boolean): Promise<boolean> => {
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
      setStaged(result.rows);
      setRules(result.ruleSet.rules);
      setRulesRevision(result.ruleSet.revision);
      setNotice(saveRule ? 'Rule saved and applied to staged rows' : 'Applied to staged rows');
      return true;
    } catch (cause) {
      try {
        const current = await api.rules();
        setRules(current.rules);
        setRulesRevision(current.revision);
      } catch { /* Keep the original make-a-rule error visible. */ }
      setError(errorText(cause));
      return false;
    }
  };

  const countRuleMatches = useCallback((pattern: string, type: CategoryRule['type']) =>
    api.countRuleMatches(year, pattern, type, staged), [year, staged]);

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
      setNotice('Saved');
      return true;
    } catch (cause) {
      await loadRows(year).catch(() => undefined);
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Groups tab: edits here write straight to the year's map.
  const assignGroup = async (category: string, group: string) => {
    setError('');
    setNotice('');
    try {
      setGroups(await api.assignGroups(year, [{ year, category, group }], groups.mapped, globalGroups.revision));
      await loadGroups(year);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const removeCategory = async (category: string) => {
    setError('');
    setNotice('');
    try {
      setGroups(await api.removeCategory(year, category, groups.mapped));
      await loadGroups(year);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const copyPreviousCategories = async () => {
    setError('');
    setNotice('');
    const before = Object.keys(groups.mapped).length;
    try {
      const next = await api.copyPreviousCategories(year, groups.mapped);
      setGroups(next);
      await loadGroups(year);
      setNotice(`Copied ${Object.keys(next.mapped).length - before} categories into ${year}`);
    } catch (cause) {
      await loadGroups(year).catch(() => undefined);
      setError(errorText(cause));
    }
  };

  const renameCategory = async (from: string, to: string, updateMatchingRules: boolean) => {
    setError('');
    setNotice('');
    try {
      await saveQueue.current;
      const nextRuleSet = await api.renameCategory(
        year,
        from,
        to,
        updateMatchingRules,
        savedRows.current,
        groups.mapped,
        rules,
        rulesRevision,
      );
      setRules(nextRuleSet.rules);
      setRulesRevision(nextRuleSet.revision);
      await loadRows(year);
      await loadGroups(year);
      setNotice(`Renamed ${from} to ${to} in ${year}`);
    } catch (cause) {
      await loadRows(year).catch(() => undefined);
      await loadGroups(year).catch(() => undefined);
      try {
        const current = await api.rules();
        setRules(current.rules);
        setRulesRevision(current.revision);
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
      setNotice('Rule deleted');
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const reloadRules = async (): Promise<boolean> => {
    try {
      const current = await api.rules();
      setRules(current.rules);
      setRulesRevision(current.revision);
      setError('');
      setNotice('Rules reloaded');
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
      setNotice('Global groups saved');
    } catch (cause) {
      try {
        const current = await api.globalGroups();
        setGlobalGroups(current);
        setGroups(groupView => ({ ...groupView, globalGroups: current.names, catalogRevision: current.revision }));
      } catch { /* Keep the original save error visible. */ }
      setError(errorText(cause));
    }
  };

  const saveConfig = async <T,>(kind: string, value: T, saver: (next: T) => Promise<void>) => {
    setError('');
    setNotice('');
    try {
      await saver(value);
      setNotice(`${kind} saved`);
    } catch (cause) {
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
      setNotice(`${year} locked`);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const unlockYear = async () => {
    setError('');
    try {
      await api.unlockYear(year);
      setNotice(`${year} unlocked`);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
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
    info, years, year, locked, legacy, rows, staged, parseErrors, profiles, rules, rulesRevision, groups, globalGroups, views, editingViewIndex, editingDashboardView,
    analysis, dashboardSpending, dashboardView, analysisFilters, analysisFilterOptions, profileName, profileTest, groupBy, chartType, busy, error, notice, needsAttention,
    setYear, setRows, setStaged, setParseErrors, setProfiles, setGroups,
    setViews, setProfileName, setProfileTest, setGroupBy, setAnalysisFilters, setAnalysisFilterOptions, setChartType, setEditingViewIndex, setEditingDashboardView, setError, setNotice,
    refresh, runAnalysis, selectYear, persistRows, updateRow, updateStagedRow, previewImport, previewImportPath, suggestImportProfile, chooseImportFiles: api.chooseImportFiles, stageImports,
    testProfile, commitStaged, applyRule, countRuleMatches, suggestRulePattern, splitRow,
    assignGroup, removeCategory, copyPreviousCategories, renameCategory, deleteRule, reloadRules, saveGlobalGroups, saveConfig, saveView, saveDashboardView, lockYear, unlockYear,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
