import { useCallback, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { api, errorText } from '../api';
import type { ParseError, StagedTransaction } from '../types';

function resolveAction<T>(action: SetStateAction<T>, current: T): T {
  return typeof action === 'function' ? (action as (value: T) => T)(current) : action;
}

/** Owns the uncommitted queue and serializes its additive JSON draft writes. */
export function useStagedDraft(onError: (message: string) => void) {
  const [staged, setStagedState] = useState<StagedTransaction[]>([]);
  const [parseErrors, setParseErrorsState] = useState<ParseError[]>([]);
  const [ready, setReady] = useState(false);
  const stagedRef = useRef<StagedTransaction[]>([]);
  const parseErrorsRef = useRef<ParseError[]>([]);
  const loadedRef = useRef(false);
  const generationRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const queueSave = useCallback((rows: StagedTransaction[], errors: ParseError[]) => {
    const generation = ++generationRef.current;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      // A newer edit already has a newer snapshot queued; don't write stale rows.
      if (!loadedRef.current || generation !== generationRef.current) return;
      try {
        if (rows.length === 0 && errors.length === 0) await api.clearStagedDraft();
        else await api.saveStagedDraft({ rows, parseErrors: errors });
      } catch (cause) {
        onError(`Could not save staged rows: ${errorText(cause)}`);
      }
    });
  }, [onError]);

  const replaceStaged = useCallback((rows: StagedTransaction[], errors: ParseError[]) => {
    stagedRef.current = rows;
    parseErrorsRef.current = errors;
    setStagedState(rows);
    setParseErrorsState(errors);
    queueSave(rows, errors);
  }, [queueSave]);

  const setStaged = useCallback<Dispatch<SetStateAction<StagedTransaction[]>>>(action => {
    replaceStaged(resolveAction(action, stagedRef.current), parseErrorsRef.current);
  }, [replaceStaged]);

  const setParseErrors = useCallback<Dispatch<SetStateAction<ParseError[]>>>(action => {
    replaceStaged(stagedRef.current, resolveAction(action, parseErrorsRef.current));
  }, [replaceStaged]);

  const flush = useCallback(async () => {
    await saveQueueRef.current;
  }, []);

  const clear = useCallback(async () => {
    replaceStaged([], []);
    await flush();
  }, [flush, replaceStaged]);

  const load = useCallback(async () => {
    loadedRef.current = false;
    setReady(false);
    await saveQueueRef.current;
    const draft = await api.loadStagedDraft();
    // Loading is only done before the queue is editable; never save this snapshot back.
    generationRef.current += 1;
    stagedRef.current = draft.rows;
    parseErrorsRef.current = draft.parseErrors;
    setStagedState(draft.rows);
    setParseErrorsState(draft.parseErrors);
    loadedRef.current = true;
    setReady(true);
  }, []);

  const ensureLoaded = useCallback(async () => {
    if (!loadedRef.current) await load();
  }, [load]);

  const reset = useCallback(() => {
    loadedRef.current = false;
    generationRef.current += 1;
    stagedRef.current = [];
    parseErrorsRef.current = [];
    setStagedState([]);
    setParseErrorsState([]);
    setReady(false);
  }, []);

  return {
    staged,
    parseErrors,
    ready,
    setStaged,
    setParseErrors,
    replaceStaged,
    clear,
    flush,
    ensureLoaded,
    reset,
  };
}
