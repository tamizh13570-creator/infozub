const state = {
  expenses: [],
  categories: [],
  pendingDeleteId: null,
  toastTimer: null,
};

const els = {
  addForm: document.getElementById('addExpenseForm'),
  addTitle: document.getElementById('addTitle'),
  addAmount: document.getElementById('addAmount'),
  addDate: document.getElementById('addDate'),
  addCategory: document.getElementById('addCategory'),
  addNotes: document.getElementById('addNotes'),
  addFormError: document.getElementById('addFormError'),

  searchInput: document.getElementById('searchInput'),
  filterCategory: document.getElementById('filterCategory'),
  filterMonth: document.getElementById('filterMonth'),
  sortSelect: document.getElementById('sortSelect'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),

  expenseList: document.getElementById('expenseList'),
  expenseCountBadge: document.getElementById('expenseCountBadge'),
  categoryBreakdown: document.getElementById('categoryBreakdown'),

  totalShown: document.getElementById('totalShown'),
  totalAllSub: document.getElementById('totalAllSub'),
  thisMonthTotal: document.getElementById('thisMonthTotal'),
  thisMonthLabel: document.getElementById('thisMonthLabel'),
  averageExpense: document.getElementById('averageExpense'),
  topCategory: document.getElementById('topCategory'),
  topCategoryAmount: document.getElementById('topCategoryAmount'),

  editModal: document.getElementById('editModal'),
  editForm: document.getElementById('editExpenseForm'),
  editId: document.getElementById('editId'),
  editTitle: document.getElementById('editTitle'),
  editAmount: document.getElementById('editAmount'),
  editDate: document.getElementById('editDate'),
  editCategory: document.getElementById('editCategory'),
  editNotes: document.getElementById('editNotes'),
  editFormError: document.getElementById('editFormError'),
  closeEditModalBtn: document.getElementById('closeEditModalBtn'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),

  toast: document.getElementById('toast'),
};

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMoney(amount) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount);
}

function formatDisplayDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function setFormError(errorEl, message) {
  if (!message) {
    errorEl.textContent = '';
    errorEl.hidden = true;
    return;
  }
  errorEl.textContent = message;
  errorEl.hidden = false;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

function populateCategorySelects(categories) {
  const createOption = (cat) => {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    return opt;
  };

  els.addCategory.replaceChildren(...categories.map(createOption));
  els.editCategory.replaceChildren(...categories.map(createOption));

  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All categories';
  els.filterCategory.replaceChildren(allOpt, ...categories.map(createOption));
}

function getFilteredExpenses() {
  const search = els.searchInput.value.trim().toLowerCase();
  const category = els.filterCategory.value;
  const month = els.filterMonth.value;
  const sort = els.sortSelect.value;

  const filtered = state.expenses.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (month && !item.date.startsWith(month)) return false;
    if (search) {
      const hay = `${item.title} ${item.notes || ''} ${item.category}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sort) {
      case 'date-asc':
        return a.date.localeCompare(b.date);
      case 'amount-desc':
        return b.amount - a.amount;
      case 'amount-asc':
        return a.amount - b.amount;
      case 'date-desc':
      default:
        return b.date.localeCompare(a.date);
    }
  });

  return filtered;
}

function renderSummary(filtered) {
  const filteredTotal = filtered.reduce((sum, item) => sum + item.amount, 0);
  els.totalShown.textContent = formatMoney(filteredTotal);
  els.totalAllSub.textContent = `Across ${state.expenses.length} total ${state.expenses.length === 1 ? 'expense' : 'expenses'}`;

  const currentMonth = todayIso().slice(0, 7);
  const monthTotal = state.expenses
    .filter((item) => item.date.startsWith(currentMonth))
    .reduce((sum, item) => sum + item.amount, 0);
  els.thisMonthTotal.textContent = formatMoney(monthTotal);
  els.thisMonthLabel.textContent = currentMonth;

  const avg = filtered.length ? filteredTotal / filtered.length : 0;
  els.averageExpense.textContent = formatMoney(avg);

  const byCategory = new Map();
  for (const item of filtered) {
    byCategory.set(item.category, (byCategory.get(item.category) || 0) + item.amount);
  }

  let topCat = '—';
  let topAmt = 0;
  for (const [cat, total] of byCategory.entries()) {
    if (total > topAmt) {
      topCat = cat;
      topAmt = total;
    }
  }
  els.topCategory.textContent = topCat;
  els.topCategoryAmount.textContent = topAmt > 0 ? formatMoney(topAmt) : 'No matching expenses';

  renderBreakdown(byCategory, filteredTotal);
}

function renderBreakdown(byCategory, total) {
  if (!byCategory.size || total <= 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Add or adjust filters to view spending by category.';
    els.categoryBreakdown.replaceChildren(empty);
    return;
  }

  const sorted = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const nodes = sorted.map(([cat, amount]) => {
    const pct = Math.round((amount / total) * 100);
    const wrapper = document.createElement('div');
    wrapper.className = 'breakdown-item';

    const row = document.createElement('div');
    row.className = 'breakdown-row';
    const nameEl = document.createElement('span');
    nameEl.textContent = cat;
    const valEl = document.createElement('strong');
    valEl.textContent = `${formatMoney(amount)} (${pct}%)`;
    row.append(nameEl, valEl);

    const bar = document.createElement('div');
    bar.className = 'breakdown-bar';
    const fill = document.createElement('div');
    fill.className = 'breakdown-fill';
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);

    wrapper.append(row, bar);
    return wrapper;
  });

  els.categoryBreakdown.replaceChildren(...nodes);
}

function createExpenseRow(expense) {
  const item = document.createElement('article');
  item.className = 'expense-item';
  item.dataset.id = expense.id;

  const main = document.createElement('div');
  main.className = 'expense-main';

  const header = document.createElement('div');
  header.className = 'expense-header';

  const title = document.createElement('span');
  title.className = 'expense-title';
  title.textContent = expense.title;

  const pill = document.createElement('span');
  pill.className = 'category-pill';
  pill.textContent = expense.category;

  header.append(title, pill);

  const meta = document.createElement('div');
  meta.className = 'expense-meta';

  const dateEl = document.createElement('span');
  dateEl.textContent = formatDisplayDate(expense.date);
  meta.appendChild(dateEl);

  if (expense.notes) {
    const notesEl = document.createElement('span');
    notesEl.className = 'expense-notes';
    notesEl.textContent = `• ${expense.notes}`;
    meta.appendChild(notesEl);
  }

  main.append(header, meta);

  const right = document.createElement('div');
  right.className = 'expense-right';

  const amount = document.createElement('span');
  amount.className = 'expense-amount';
  amount.textContent = formatMoney(expense.amount);

  const actions = document.createElement('div');
  actions.className = 'expense-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn btn-secondary btn-sm';
  editBtn.textContent = 'Edit';
  editBtn.addEventListener('click', () => openEditModal(expense));

  if (state.pendingDeleteId === expense.id) {
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn btn-danger btn-sm';
    confirmBtn.textContent = 'Confirm Delete';
    confirmBtn.addEventListener('click', () => handleDeleteExpense(expense.id));

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      state.pendingDeleteId = null;
      render();
    });

    actions.append(editBtn, confirmBtn, cancelBtn);
  } else {
    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger-outline btn-sm';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => {
      state.pendingDeleteId = expense.id;
      render();
    });

    actions.append(editBtn, deleteBtn);
  }

  right.append(amount, actions);
  item.append(main, right);
  return item;
}

function render() {
  const filtered = getFilteredExpenses();
  els.expenseCountBadge.textContent = String(filtered.length);
  renderSummary(filtered);

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const msg = document.createElement('p');
    msg.textContent = state.expenses.length
      ? 'No expenses match your current filters.'
      : 'No expenses recorded yet. Add your first expense on the left.';
    empty.appendChild(msg);
    els.expenseList.replaceChildren(empty);
    return;
  }

  els.expenseList.replaceChildren(...filtered.map(createExpenseRow));
}

function openEditModal(expense) {
  state.pendingDeleteId = null;
  setFormError(els.editFormError, '');
  els.editId.value = expense.id;
  els.editTitle.value = expense.title;
  els.editAmount.value = String(expense.amount);
  els.editDate.value = expense.date;
  els.editCategory.value = expense.category;
  els.editNotes.value = expense.notes || '';
  els.editModal.showModal();
  els.editTitle.focus();
}

function closeEditModal() {
  if (els.editModal.open) {
    els.editModal.close();
  }
}

async function loadExpenses() {
  const data = await apiRequest('/api/expenses');
  state.expenses = data.expenses || [];
  state.categories = data.categories || [];
  populateCategorySelects(state.categories);
  render();
}

async function handleAddExpense(event) {
  event.preventDefault();
  setFormError(els.addFormError, '');

  const payload = {
    title: els.addTitle.value,
    amount: Number(els.addAmount.value),
    date: els.addDate.value,
    category: els.addCategory.value,
    notes: els.addNotes.value,
  };

  try {
    const { expense } = await apiRequest('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    state.expenses.unshift(expense);
    els.addForm.reset();
    els.addDate.value = todayIso();
    render();
    showToast('Expense added');
    els.addTitle.focus();
  } catch (err) {
    setFormError(els.addFormError, err.message);
  }
}

async function handleEditExpense(event) {
  event.preventDefault();
  setFormError(els.editFormError, '');

  const id = els.editId.value;
  const payload = {
    title: els.editTitle.value,
    amount: Number(els.editAmount.value),
    date: els.editDate.value,
    category: els.editCategory.value,
    notes: els.editNotes.value,
  };

  try {
    const { expense } = await apiRequest(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    state.expenses = state.expenses.map((item) => (item.id === id ? expense : item));
    closeEditModal();
    render();
    showToast('Expense updated');
  } catch (err) {
    setFormError(els.editFormError, err.message);
  }
}

async function handleDeleteExpense(id) {
  try {
    await apiRequest(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    state.expenses = state.expenses.filter((item) => item.id !== id);
    state.pendingDeleteId = null;
    render();
    showToast('Expense deleted');
  } catch (err) {
    showToast(err.message);
  }
}

function exportFilteredCsv() {
  const rows = getFilteredExpenses();
  if (!rows.length) {
    showToast('No expenses to export');
    return;
  }
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Date', 'Title', 'Category', 'Amount', 'Notes'].join(','),
    ...rows.map((item) =>
      [item.date, item.title, item.category, item.amount.toFixed(2), item.notes || '']
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `expenses-${todayIso()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function init() {
  els.addDate.value = todayIso();

  els.addForm.addEventListener('submit', handleAddExpense);
  els.editForm.addEventListener('submit', handleEditExpense);
  els.closeEditModalBtn.addEventListener('click', closeEditModal);
  els.cancelEditBtn.addEventListener('click', closeEditModal);
  els.editModal.addEventListener('click', (event) => {
    if (event.target === els.editModal) closeEditModal();
  });

  [els.searchInput, els.filterCategory, els.filterMonth, els.sortSelect].forEach((control) => {
    control.addEventListener('input', render);
    control.addEventListener('change', render);
  });

  els.clearFiltersBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    els.filterCategory.value = 'all';
    els.filterMonth.value = '';
    els.sortSelect.value = 'date-desc';
    render();
  });

  els.exportCsvBtn.addEventListener('click', exportFilteredCsv);

  loadExpenses().catch((err) => {
    showToast(`Failed to load expenses: ${err.message}`);
  });
}

init();
