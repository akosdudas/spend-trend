import assert from 'node:assert/strict';
import test, { mock, type TestContext } from 'node:test';
import type { BankProfile, CommittedTransaction, StagedDraft, StagedTransaction } from '../frontend/src/types.ts';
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

const committed: CommittedTransaction = {
  date: '2027-01-01',
  amount: '-10.00',
  currency: 'EUR',
  type: 'expense',
  rawDescription: 'Payment',
  category: 'Bills',
  notes: '',
};

const partner: CommittedTransaction = {
  ...committed,
  date: '2027-01-02',
  amount: '10.00',
  rawDescription: 'Refund',
};

const staged: StagedTransaction = {
  ...committed,
  sourceProfile: 'Everyday account',
  sourceDetails: [{ name: 'Reference', value: 'abc' }],
  oppositePair: partner,
};

function rawPreview() {
  return {
    rows: [{ ...committed }],
    sourceColumns: [[
      { name: 'Date', value: '2027-01-01' },
      { name: 'Amount', value: '-10,00' },
      { name: 'Description', value: 'Payment' },
      { name: 'Reference', value: 'abc' },
      { name: 'Empty', value: '' },
    ]],
    parsedColumns: ['Date', 'Amount', 'Description'],
    errors: [],
    years: [],
  };
}

test('CSV import creates staged rows with profile and source details at the API boundary', async context => {
  const raw = rawPreview();
  const { api, invoke } = await loadApi(context, (command, args) => {
    assert.equal(command, 'import_csv');
    assert.deepEqual(args, { profileName: 'Everyday account', bytes: [1, 2] });
    return raw;
  });

  const preview = await api.importCsv('Everyday account', [1, 2]);

  assert.equal(invoke.mock.callCount(), 1);
  assert.deepEqual(preview.rows, [{
    ...committed,
    sourceProfile: 'Everyday account',
    sourceDetails: [{ name: 'Reference', value: 'abc' }],
  }]);
  assert.deepEqual(raw.rows, [{ ...committed }], 'the wire response is not mutated');
});

test('file imports and profile tests attribute rows to the selected or draft profile', async context => {
  const commands: Array<{ command: string; args: Record<string, unknown> }> = [];
  const { api } = await loadApi(context, (command, args) => {
    commands.push({ command, args });
    return rawPreview();
  });
  const draft: BankProfile = {
    name: 'Draft account',
    defaultCurrency: 'EUR',
    delimiter: ';',
    dateColumn: 'Date',
    dateFormat: '%Y-%m-%d',
    amountColumn: 'Amount',
    decimalSeparator: ',',
    descriptionColumns: ['Description'],
  };

  const fromFile = await api.importCsvFile('/synthetic/account.csv', 'Everyday account');
  const fromDraft = await api.testBankProfile(draft, []);

  assert.equal(commands[0].command, 'import_csv_file');
  assert.equal(commands[0].args.path, '/synthetic/account.csv');
  assert.equal(commands[0].args.profileName, 'Everyday account');
  assert.equal(commands[1].command, 'test_bank_profile');
  assert.equal(commands[1].args.profile, draft);
  assert.equal(fromFile.rows[0].sourceProfile, 'Everyday account');
  assert.equal(fromDraft.rows[0].sourceProfile, 'Draft account');
});

test('every row-sending Tauri command serializes only committed fields', async context => {
  const { api, invoke } = await loadApi(context, () => null);

  await api.saveYear(2027, [staged], [staged]);
  await api.commitRows(toCommittedTransactions([staged]));
  await api.detectOppositePairs([staged]);
  await api.renameCategory(2027, 'expense', 'Old', 'New', false, [staged], { income: {}, expense: {} }, [], 'revision');
  await api.applyRuleToStaged('payment', 'expense', 'Bills', false, 'revision', [staged]);
  await api.countRuleMatches(2027, 'payment', [staged]);
  await api.splitTransaction(2027, [staged], [staged], 0, '1.00', 'Bills');
  await api.previewBulkConversion([staged], 'EUR', 'USD', '2', 'multiply', true);
  await api.applyBulkEdit([staged], [0], { type: 'delete' });
  await api.applyBulkEdit([staged], [0], { type: 'split', splitAmount: '1.00', category: 'Car' });

  const calls = invoke.mock.calls;
  assert.deepEqual(calls.map(call => call.arguments[0]), [
    'save_year',
    'commit_rows',
    'detect_opposite_pairs',
    'rename_category',
    'apply_rule_to_staged',
    'count_rule_matches',
    'split_transaction',
    'preview_bulk_conversion',
    'apply_bulk_edit',
    'apply_bulk_edit',
  ]);
  const payloads = [
    calls[0].arguments[1].baseRows,
    calls[0].arguments[1].rows,
    calls[1].arguments[1].rows,
    calls[2].arguments[1].rows,
    calls[3].arguments[1].baseRows,
    calls[4].arguments[1].rows,
    calls[5].arguments[1].staged,
    calls[6].arguments[1].baseRows,
    calls[6].arguments[1].rows,
    calls[7].arguments[1].rows,
    calls[8].arguments[1].rows,
    calls[9].arguments[1].rows,
  ];
  for (const rows of payloads) {
    assert.deepEqual(rows, [committed]);
  }
  assert.deepEqual(calls[9].arguments[1].operation, {
    type: 'split', splitAmount: '1.00', category: 'Car',
  });
});

test('staged draft commands preserve review metadata and parse errors across the boundary', async context => {
  const draft: StagedDraft = {
    rows: [staged],
    parseErrors: [{ lineNumber: 4, message: 'Synthetic parse error' }],
  };
  const commands: Array<{ command: string; args: Record<string, unknown> }> = [];
  const { api } = await loadApi(context, (command, args) => {
    commands.push({ command, args });
    return command === 'load_staged_draft' ? draft : null;
  });

  assert.equal(await api.loadStagedDraft(), draft);
  await api.saveStagedDraft(draft);
  await api.clearStagedDraft();

  assert.deepEqual(commands, [
    { command: 'load_staged_draft', args: undefined },
    { command: 'save_staged_draft', args: { draft } },
    { command: 'clear_staged_draft', args: undefined },
  ]);
});
