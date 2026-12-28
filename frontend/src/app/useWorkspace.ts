import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorText } from '../api';
import type {
  AnalysisRow, AppInfo, BankProfile, CategoryRule, GroupEditor,
  ParseError, ParseResult, SavedView, Transaction, YearInfo,
} from '../types';

export type ChartType = NonNullable<SavedView['chart']>;

export function useWorkspace() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [years, setYears] = useState<YearInfo[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState<Transaction[]>([]);
  const [staged, setStaged] = useState<Transaction[]>([]);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [groups, setGroups] = useState<GroupEditor>({});
  const [groupText, setGroupText] = useState('{}');
  const [views, setViews] = useState<SavedView[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisRow[]>([]);
  const [profileName, setProfileName] = useState('');
  const [profileTest, setProfileTest] = useState<ParseResult | null>(null);
  const [groupBy, setGroupBy] = useState('category');
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async (selectedYear?: number) => {
    setBusy(true);
    setError('');
    try {
      const appInfo = await api.info();
      if (!appInfo.configured) {
        setInfo(appInfo);
        setYears([]);
        setRows([]);
        setViews([]);
        return;
      }
      const nextYears = await api.years();
      const chosenYear = selectedYear ?? new Date().getFullYear();
      setInfo(appInfo);
      setYears(nextYears);
      setYear(chosenYear);
      setRows(await api.loadYear(chosenYear));
      const [nextProfiles, nextRules, nextGroups, nextViews] = await Promise.all([
        api.profiles(), api.rules(), api.groupEditor(), api.views(),
      ]);
      setProfiles(nextProfiles);
      setRules(nextRules);
      setGroups(nextGroups);
      setGroupText(JSON.stringify(nextGroups, null, 2));
      setViews(nextViews);
      setProfileName(nextProfiles[0]?.name ?? '');
      setAnalysis(await api.analyze(groupBy));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, [groupBy]);

  useEffect(() => { void refresh(); }, [refresh]);

  const runAnalysis = useCallback(async (dimension = groupBy) => {
    setBusy(true);
    setError('');
    try {
      setAnalysis(await api.analyze(dimension));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }, [groupBy]);

  const selectYear = async (selectedYear: number) => {
    setYear(selectedYear);
    try {
      setRows(await api.loadYear(selectedYear));
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const persistRows = async (next: Transaction[]) => {
    setRows(next);
    setError('');
    try {
      await api.saveYear(year, next);
      setNotice('Saved');
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const updateRow = (index: number, patch: Partial<Transaction>, isStaged = false) => {
    const source = isStaged ? staged : rows;
    const next = source.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row);
    if (isStaged) setStaged(next); else setRows(next);
  };

  const importFile = async (file?: File) => {
    if (!file || !profileName) {
      setError('Choose a CSV file and a bank profile first.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const parsed = await api.importCsv(
        profileName,
        Array.from(new Uint8Array(await file.arrayBuffer())),
      );
      setStaged(current => [...current, ...parsed.rows]);
      setParseErrors(parsed.errors);
      setNotice(`${parsed.rows.length} rows ready for review`);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const testProfile = async (file?: File) => {
    if (!file || !profileName) {
      setError('Choose a sample CSV and a bank profile first.');
      return;
    }
    setError('');
    try {
      setProfileTest(await api.importCsv(
        profileName,
        Array.from(new Uint8Array(await file.arrayBuffer())),
      ));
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
        staged,
      );
      setStaged(result.rows);
      if (saveRule) setRules(result.rules);
      setNotice(saveRule ? 'Rule saved and applied to staged rows' : 'Applied to staged rows');
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    }
  };

  const countRuleMatches = useCallback((pattern: string) =>
    api.countRuleMatches(year, pattern, staged), [year, staged]);

  const suggestRulePattern = useCallback((description: string) =>
    api.rulePatternSuggestion(description), []);

  const splitRow = async (
    rowIndex: number,
    splitAmount: string,
    splitCategory: string,
  ): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      const updated = await api.splitTransaction(year, rows, rowIndex, splitAmount, splitCategory);
      setRows(updated);
      setNotice('Saved');
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveGroupEditor = async (next: GroupEditor): Promise<boolean> => {
    setError('');
    setNotice('');
    try {
      const saved = await api.saveGroupEditor(next);
      setGroups(saved);
      setGroupText(JSON.stringify(saved, null, 2));
      setNotice('Groups saved');
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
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

  const saveView = async (view: SavedView) => {
    const next = [...views, view];
    setError('');
    setNotice('');
    try {
      await api.saveViews(next);
      setNotice('View saved');
    } catch (cause) {
      setError(errorText(cause));
    }
    setViews(next);
  };

  const closeYear = async () => {
    setError('');
    try {
      await api.closeYear(year);
      setNotice(`${year} closed`);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const reopenYear = async () => {
    setError('');
    try {
      await api.reopenYear(year);
      setNotice(`${year} reopened`);
      await refresh(year);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const needsAttention = useMemo(
    () => rows.filter(row => !row.category.trim()).length
      + staged.filter(row => row.type !== 'skip' && !row.category.trim()).length,
    [rows, staged],
  );

  return {
    info, years, year, rows, staged, parseErrors, profiles, rules, groups, groupText, views,
    analysis, profileName, profileTest, groupBy, chartType, busy, error, notice, needsAttention,
    setYear, setRows, setStaged, setParseErrors, setProfiles, setRules, setGroups, setGroupText,
    setViews, setProfileName, setProfileTest, setGroupBy, setChartType, setError, setNotice,
    refresh, runAnalysis, selectYear, persistRows, updateRow, importFile, testProfile, commitStaged,
    applyRule, countRuleMatches, suggestRulePattern, splitRow, saveGroupEditor, saveConfig, saveView, closeYear,
    reopenYear,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
