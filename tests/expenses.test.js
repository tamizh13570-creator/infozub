const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createExpenseStore, validateExpenseInput } = require('../src/store');
const { createRequestHandler } = require('../src/server');

function makeTempDataFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'expense-test-'));
  return {
    dir,
    filePath: path.join(dir, 'expenses.json'),
  };
}

test('validateExpenseInput rejects invalid payloads and accepts valid ones', () => {
  assert.equal(validateExpenseInput(null).valid, false);
  assert.equal(validateExpenseInput({ title: '  ', amount: 10, date: '2026-12-08' }).valid, false);
  assert.equal(validateExpenseInput({ title: 'Coffee', amount: -5, date: '2026-12-08' }).valid, false);
  assert.equal(validateExpenseInput({ title: 'Coffee', amount: 5, date: '2026-02-30' }).valid, false);
  assert.equal(validateExpenseInput({ title: 'Coffee', amount: 5, date: '2026-12-08', category: 'Unknown' }).valid, false);

  const ok = validateExpenseInput({
    title: '  Lunch  ',
    amount: 12.345,
    category: 'Food & Dining',
    date: '2026-12-08',
    notes: '  Cafe  ',
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.value, {
    title: 'Lunch',
    amount: 12.35,
    category: 'Food & Dining',
    date: '2026-12-08',
    notes: 'Cafe',
  });
});

test('expense store supports create, list, update, delete, and disk persistence', () => {
  const { dir, filePath } = makeTempDataFile();
  try {
    const store = createExpenseStore(filePath);
    assert.deepEqual(store.list(), []);

    const created = store.create({
      title: 'Internet Bill',
      amount: 59.99,
      category: 'Utilities',
      date: '2026-12-01',
      notes: 'Monthly fiber',
    });
    assert.equal(created.ok, true);
    assert.equal(created.status, 201);

    const createdNewer = store.create({
      title: 'Train Ticket',
      amount: 18.5,
      category: 'Transport',
      date: '2026-12-08',
    });
    assert.equal(createdNewer.ok, true);

    const listed = store.list();
    assert.equal(listed.length, 2);
    assert.equal(listed[0].id, createdNewer.data.id);

    const updated = store.update(created.data.id, {
      title: 'Fiber Internet',
      amount: 64.99,
      category: 'Utilities',
      date: '2026-12-02',
      notes: 'Upgraded plan',
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.data.title, 'Fiber Internet');
    assert.equal(updated.data.amount, 64.99);

    const reloadedStore = createExpenseStore(filePath);
    assert.equal(reloadedStore.getById(created.data.id).title, 'Fiber Internet');

    const deleted = reloadedStore.remove(created.data.id);
    assert.equal(deleted.ok, true);
    assert.equal(reloadedStore.list().length, 1);

    const missingDelete = reloadedStore.remove('does-not-exist');
    assert.equal(missingDelete.ok, false);
    assert.equal(missingDelete.status, 404);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function invokeHandler(handler, method, url, body) {
  return new Promise((resolve, reject) => {
    const rawBody = body === undefined ? '' : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody)] : []);
    req.method = method;
    req.url = url;
    req.headers = rawBody ? { 'content-type': 'application/json' } : {};

    const chunks = [];
    const res = {
      statusCode: 200,
      headers: {},
      writeHead(status, headers = {}) {
        this.statusCode = status;
        this.headers = headers;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: this.statusCode,
          headers: this.headers,
          text,
          json() {
            return JSON.parse(text);
          },
        });
      },
    };

    Promise.resolve(handler(req, res)).catch(reject);
  });
}

test('HTTP handler supports add, edit, delete, and static UI serving', async () => {
  const { dir, filePath } = makeTempDataFile();
  const handler = createRequestHandler({ dataFile: filePath });

  try {
    const htmlRes = await invokeHandler(handler, 'GET', '/');
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.text, /Expense Ledger/);

    const listEmpty = await invokeHandler(handler, 'GET', '/api/expenses');
    assert.equal(listEmpty.status, 200);
    assert.deepEqual(listEmpty.json().expenses, []);

    const badPost = await invokeHandler(handler, 'POST', '/api/expenses', {
      title: '',
      amount: 0,
      date: '2026-12-08',
    });
    assert.equal(badPost.status, 400);

    const createRes = await invokeHandler(handler, 'POST', '/api/expenses', {
      title: 'Groceries',
      amount: 42.75,
      category: 'Food & Dining',
      date: '2026-12-08',
      notes: 'Weekly produce',
    });
    assert.equal(createRes.status, 201);
    const { expense } = createRes.json();
    assert.equal(expense.title, 'Groceries');
    assert.equal(expense.amount, 42.75);

    const editRes = await invokeHandler(handler, 'PUT', `/api/expenses/${expense.id}`, {
      title: 'Organic Groceries',
      amount: 50,
      category: 'Food & Dining',
      date: '2026-12-08',
      notes: 'Updated receipt',
    });
    assert.equal(editRes.status, 200);
    const { expense: edited } = editRes.json();
    assert.equal(edited.title, 'Organic Groceries');
    assert.equal(edited.amount, 50);

    const deleteRes = await invokeHandler(handler, 'DELETE', `/api/expenses/${expense.id}`);
    assert.equal(deleteRes.status, 200);

    const listAfterDelete = await invokeHandler(handler, 'GET', '/api/expenses');
    assert.equal(listAfterDelete.json().expenses.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
