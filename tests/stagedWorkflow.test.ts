import assert from 'node:assert/strict';
import test, { mock, type TestContext } from 'node:test';
import type { CommittedTransaction, StagedDraft } from '../frontend/src/types.ts';
import { partitionSelectedRows } from '../frontend/src/utils/stagedSelection.ts';
import { toCommittedTransactions } from '../frontend/src/utils/transactionConversion.ts';

let moduleCounter = 0;

async function loadApi(
  context: TestContext,
  handler: (command: string, args: Record<string, unknown>) => unknown,
) {
  const invoke = mock.fn(handler);
  context.mock.module('@tauri-apps/api/core', { exports: { invoke } });
  const { api } = await import(`../frontend/src/api.ts?test=${moduleCounter++}`);
  return { api, invoke };
}

const previewRows: CommittedTransaction[] = [
  { date: '2027-01-01', amount: '-10.00', currency: 'EUR', type: 'expense', rawDescription: 'Card payment', category: '', notes: '' },
  { date: '2027-01-02', amount: '-5.00', currency: 'EUR', type: 'expense', rawDescription: 'Market', category: 'Food', notes: 'reviewed' },
  { date: '2027-01-03', amount: '-20.00', currency: 'EUR', type: 'expense', rawDescription: 'Rent', category: 'Home', notes: '' },
  { date: '2027-01-03', amount: '10.00', currency: 'EUR', type: 'income', rawDescription: 'Refund', category: '', notes: '' },
];

function rawPreview() {
  return {
    rows: previewRows.map(row => ({ ...row })),
    sourceColumns: previewRows.map((row, index) => [
      { name: 'Date', value: row.date },
      { name: 'Amount', value: row.amount },
      { name: 'Description', value: row.rawDescription },
      { name: 'Reference', value: `ref-${index + 1}` },
    ]),
    parsedColumns: ['Date', 'Amount', 'Description'],
    errors: [{ lineNumber: 9, message: 'Synthetic parse error' }],
    years: [{ year: 2027, state: 'missing', locked: false, imported: 4, possibleDuplicates: [] }],
  };
}

test('staged draft reloads and selective commit keeps the unselected remainder and metadata', async context => {
  let draft: StagedDraft = { rows: [], parseErrors: [] };
  const committed: CommittedTransaction[] = [];
  const commands: string[] = [];
  const { api } = await loadApi(context, (command, args) => {
    commands.push(command);
    switch (command) {
      case 'import_csv':
        assert.deepEqual(args, { profileName: 'Synthetic bank', bytes: [1, 2, 3] });
        return rawPreview();
      case 'detect_opposite_pairs': {
        const rows = args.rows as CommittedTransaction[];
        assert.ok(rows.every(row => Object.keys(row).length === 7), 'detection receives committed fields only');
        assert.equal(rows.length, 4);
        const marked = rows.map(row => ({ ...row }));
        const pairRecords = rows.map(() => null as CommittedTransaction | null);
        marked[0] = { ...marked[0], type: 'skip', category: '' };
        marked[3] = { ...marked[3], type: 'skip', category: '' };
        pairRecords[0] = { ...rows[3] };
        pairRecords[3] = { ...rows[0] };
        return { rows: marked, pairs: 1, pairRecords };
      }
      case 'load_staged_draft':
        return structuredClone(draft);
      case 'save_staged_draft':
        draft = structuredClone(args.draft as StagedDraft);
        return null;
      case 'clear_staged_draft':
        draft = { rows: [], parseErrors: [] };
        return null;
      case 'commit_rows': {
        const rows = args.rows as CommittedTransaction[];
        for (const row of rows) {
          assert.deepEqual(
            Object.keys(row).sort(),
            ['amount', 'category', 'currency', 'date', 'notes', 'rawDescription', 'type'],
            'committed rows carry only committed fields',
          );
        }
        // Rust commit_rows ignores selected skip rows instead of writing them.
        committed.push(...rows.filter(row => row.type !== 'skip').map(row => ({ ...row })));
        return null;
      }
      default:
        assert.fail(`Unexpected command: ${command}`);
    }
  });

  const preview = await api.importCsv('Synthetic bank', [1, 2, 3]);
  const detected = await api.detectOppositePairs(preview.rows);
  const staged = detected.rows.map((row, index) => {
    const oppositePair = detected.pairRecords[index];
    return {
      ...preview.rows[index],
      ...row,
      ...(oppositePair ? { oppositePair } : {}),
    };
  });

  assert.equal(preview.rows[0].sourceProfile, 'Synthetic bank');
  assert.deepEqual(preview.rows[0].sourceDetails, [{ name: 'Reference', value: 'ref-1' }]);
  assert.equal(detected.pairs, 1);
  assert.deepEqual(staged.map(row => row.type), ['skip', 'expense', 'expense', 'skip']);
  assert.equal(staged[0].oppositePair?.rawDescription, 'Refund');
  assert.equal(staged[3].oppositePair?.rawDescription, 'Card payment');

  const firstDraft: StagedDraft = { rows: staged, parseErrors: preview.errors };
  await api.saveStagedDraft(firstDraft);
  assert.equal(committed.length, 0, 'saving staged rows never commits year rows');

  const reloaded = await api.loadStagedDraft();
  assert.deepEqual(reloaded, firstDraft, 'review metadata and parse errors survive draft reload');
  assert.equal(reloaded.rows[0].sourceProfile, 'Synthetic bank');
  assert.deepEqual(reloaded.rows[0].sourceDetails, [{ name: 'Reference', value: 'ref-1' }]);
  assert.equal(reloaded.rows[0].oppositePair?.rawDescription, 'Refund');
  assert.equal(reloaded.parseErrors[0].lineNumber, 9);

  const firstSelection = partitionSelectedRows(reloaded.rows, new Set([0, 2]));
  assert.deepEqual(firstSelection.selectedRows.map(row => row.rawDescription), ['Card payment', 'Rent']);
  assert.deepEqual(firstSelection.remainingRows.map(row => row.rawDescription), ['Market', 'Refund']);
  await api.commitRows(toCommittedTransactions(firstSelection.selectedRows));
  await api.saveStagedDraft({
    rows: firstSelection.remainingRows,
    parseErrors: firstSelection.remainingRows.length === 0 ? [] : reloaded.parseErrors,
  });

  const afterFirstCommit = await api.loadStagedDraft();
  assert.deepEqual(afterFirstCommit.rows.map(row => row.rawDescription), ['Market', 'Refund']);
  assert.equal(afterFirstCommit.rows[0].sourceProfile, 'Synthetic bank');
  assert.deepEqual(afterFirstCommit.rows[0].sourceDetails, [{ name: 'Reference', value: 'ref-2' }]);
  assert.equal(afterFirstCommit.rows[0].oppositePair, undefined);
  assert.equal(afterFirstCommit.rows[1].type, 'skip');
  assert.equal(afterFirstCommit.rows[1].oppositePair?.rawDescription, 'Card payment');
  assert.deepEqual(afterFirstCommit.parseErrors, preview.errors);
  assert.deepEqual(committed.map(row => row.rawDescription), ['Rent']);
  assert.deepEqual(committed.map(row => row.type), ['expense']);

  const finalSelection = partitionSelectedRows(afterFirstCommit.rows, new Set([0, 1]));
  assert.equal(finalSelection.remainingRows.length, 0);
  await api.commitRows(toCommittedTransactions(finalSelection.selectedRows));
  await api.clearStagedDraft();

  assert.deepEqual(await api.loadStagedDraft(), { rows: [], parseErrors: [] });
  assert.deepEqual(committed.map(row => row.rawDescription).sort(), ['Market', 'Rent']);
  assert.ok(committed.every(row => row.type !== 'skip'));
  for (const row of committed) {
    assert.deepEqual(
      Object.keys(row).sort(),
      ['amount', 'category', 'currency', 'date', 'notes', 'rawDescription', 'type'],
    );
  }
  assert.deepEqual(commands, [
    'import_csv',
    'detect_opposite_pairs',
    'save_staged_draft',
    'load_staged_draft',
    'commit_rows',
    'save_staged_draft',
    'load_staged_draft',
    'commit_rows',
    'clear_staged_draft',
    'load_staged_draft',
  ]);
});
