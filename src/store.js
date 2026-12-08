const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_CATEGORIES = [
  'Food & Dining',
  'Transport',
  'Utilities',
  'Shopping',
  'Entertainment',
  'Health',
  'Housing',
  'Other',
];

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Validates and normalizes an incoming expense payload.
 * @param {Record<string, unknown>} input
 * @returns {{ valid: true, value: object } | { valid: false, error: string }}
 */
function validateExpenseInput(input) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    return { valid: false, error: 'Title is required.' };
  }
  if (title.length > 120) {
    return { valid: false, error: 'Title must be 120 characters or fewer.' };
  }

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Amount must be a positive number.' };
  }

  const category = typeof input.category === 'string' && input.category.trim()
    ? input.category.trim()
    : 'Other';
  if (!ALLOWED_CATEGORIES.includes(category)) {
    return { valid: false, error: `Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}.` };
  }

  const date = typeof input.date === 'string' ? input.date.trim() : '';
  if (!isValidIsoDate(date)) {
    return { valid: false, error: 'Date must be a valid YYYY-MM-DD value.' };
  }

  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 300) : '';

  return {
    valid: true,
    value: {
      title,
      amount: Math.round(amount * 100) / 100,
      category,
      date,
      notes,
    },
  };
}

/**
 * Creates a JSON-file-backed store for expenses.
 * @param {string} filePath
 */
function createExpenseStore(filePath) {
  const dir = path.dirname(filePath);

  function ensureStoreFile() {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, '[]', 'utf8');
    }
  }

  function readAll() {
    ensureStoreFile();
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  }

  function writeAll(expenses) {
    ensureStoreFile();
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(expenses, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  return {
    list() {
      return readAll().sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
      });
    },

    getById(id) {
      return readAll().find((item) => item.id === id) || null;
    },

    create(input) {
      const check = validateExpenseInput(input);
      if (!check.valid) {
        return { ok: false, status: 400, error: check.error };
      }
      const now = new Date().toISOString();
      const expense = {
        id: crypto.randomUUID(),
        ...check.value,
        createdAt: now,
        updatedAt: now,
      };
      const expenses = readAll();
      expenses.push(expense);
      writeAll(expenses);
      return { ok: true, status: 201, data: expense };
    },

    update(id, input) {
      const check = validateExpenseInput(input);
      if (!check.valid) {
        return { ok: false, status: 400, error: check.error };
      }
      const expenses = readAll();
      const index = expenses.findIndex((item) => item.id === id);
      if (index === -1) {
        return { ok: false, status: 404, error: 'Expense not found.' };
      }
      const updated = {
        ...expenses[index],
        ...check.value,
        updatedAt: new Date().toISOString(),
      };
      expenses[index] = updated;
      writeAll(expenses);
      return { ok: true, status: 200, data: updated };
    },

    remove(id) {
      const expenses = readAll();
      const index = expenses.findIndex((item) => item.id === id);
      if (index === -1) {
        return { ok: false, status: 404, error: 'Expense not found.' };
      }
      const [removed] = expenses.splice(index, 1);
      writeAll(expenses);
      return { ok: true, status: 200, data: removed };
    },
  };
}

module.exports = {
  ALLOWED_CATEGORIES,
  validateExpenseInput,
  createExpenseStore,
};
