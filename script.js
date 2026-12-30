const $ = id => document.getElementById(id);
const CATS = {
  expense: ['Food', 'Travel', 'Bills', 'Shopping', 'Education', 'Health', 'Other'],
  income: ['Salary', 'Pocket money', 'Other']
};

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch (e) { alert('Saved data could not be read.'); return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { alert('Data could not be saved.'); }
}

let user = load('session', null);
let data = { name: '', budget: 0, tx: [] };
let editId = null;
let charts = [];

const money = n => '₹' + n.toLocaleString('en-IN');
const today = () => new Date().toLocaleDateString('en-CA');
const sum = arr => Math.round(arr.reduce((s, t) => s + t.amount, 0) * 100) / 100;
const ofType = type => data.tx.filter(t => t.type === type);
const persist = () => save('data:' + user, data);
const safe = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function hash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}
$('authForm').onsubmit = async e => {
  e.preventDefault();
  const email = $('authEmail').value.trim().toLowerCase();
  const pass = await hash($('authPass').value);
  const users = load('users', {});
  if (e.submitter.value === 'register') {
    if (users[email]) return alert('Account already exists. Please log in.');
    users[email] = pass;
    save('users', users);
  } else if (users[email] !== pass) {
    return alert('Wrong email or password. New user? Register first.');
  }
  save('session', email);
  location.reload();
};
$('logout').onclick = () => { localStorage.removeItem('session'); location.reload(); };

function fillCategories() {
  $('category').innerHTML = CATS[$('type').value].map(c => `<option>${c}</option>`).join('');
}
$('type').onchange = fillCategories;

$('txForm').onsubmit = e => {
  e.preventDefault();
  const amount = Number($('amount').value);
  const date = $('date').value;
  if (!(amount > 0) || !date) return alert('Enter an amount above 0 and pick a date.');
  const tx = { id: editId ?? Date.now(), type: $('type').value, amount,
    category: $('category').value, date, desc: $('desc').value.trim() };
  data.tx = data.tx.filter(t => t.id !== tx.id).concat(tx);
  editId = null;
  e.target.reset();
  fillCategories();
  $('date').value = today();
  persist();
  render();
};

$('list').onclick = e => {
  const { id, act } = e.target.dataset;
  if (!act) return;
  const t = data.tx.find(x => x.id === Number(id));
  if (act === 'delete') {
    if (!confirm('Delete this transaction?')) return;
    data.tx = data.tx.filter(x => x !== t);
    if (editId === t.id) editId = null;
    persist();
    render();
  } else {
    editId = t.id;
    $('type').value = t.type;
    fillCategories();
    for (const f of ['amount', 'category', 'date', 'desc']) $(f).value = t[f];
  }
};

$('budgetForm').onsubmit = e => {
  e.preventDefault();
  const value = Number($('budgetInput').value);
  if (!(value > 0)) return alert('Budget must be above 0.');
  data.budget = value;
  persist();
  render();
};
$('profileForm').onsubmit = e => {
  e.preventDefault();
  data.name = $('name').value.trim();
  persist();
  alert('Profile saved');
};

function row(t, buttons) {
  const actions = buttons ? `<td>
    <button class="btn btn-sm btn-outline-secondary" data-act="edit" data-id="${t.id}">Edit</button>
    <button class="btn btn-sm btn-outline-danger" data-act="delete" data-id="${t.id}">Delete</button></td>` : '';
  return `<tr><td>${t.date}</td><td>${t.category}</td><td>${safe(t.desc)}</td>
    <td class="${t.type === 'income' ? 'text-success' : 'text-danger'}">${money(t.amount)}</td>${actions}</tr>`;
}

function render() {
  const income = sum(ofType('income'));
  const expense = sum(ofType('expense'));
  $('balance').textContent = money(Math.round((income - expense) * 100) / 100);
  $('totalIncome').textContent = money(income);
  $('totalExpense').textContent = money(expense);

  const sorted = [...data.tx].sort((a, b) => b.date.localeCompare(a.date));
  $('list').innerHTML = sorted.map(t => row(t, true)).join('');
  $('recent').innerHTML = sorted.slice(0, 5).map(t => row(t)).join('') || '<tr><td>No transactions yet. Add one in Transactions.</td></tr>';

  const month = today().slice(0, 7);
  const spent = sum(ofType('expense').filter(t => t.date.startsWith(month)));
  const left = Math.round((data.budget - spent) * 100) / 100;
  const status = !data.budget ? 'Set a monthly budget in the Budget page.'
    : left >= 0 ? `${money(left)} left in this month's budget.`
    : `Budget exceeded by ${money(-left)}.`;
  const color = !data.budget ? 'info' : left >= 0 ? 'success' : 'danger';
  $('budgetStatus').textContent = status;
  $('budgetStatus').className = 'alert alert-' + color;
  $('bar').style.width = data.budget ? Math.min(100, spent / data.budget * 100) + '%' : '0';
  $('bar').className = 'progress-bar bg-' + color;
  $('budgetText').textContent = `Spent this month: ${money(spent)} of ${money(data.budget)}. ${status}`;
  renderReport();
}

function groupBy(list, keyOf) {
  const out = {};
  for (const t of list) out[keyOf(t)] = (out[keyOf(t)] || 0) + t.amount;
  return out;
}
function renderReport() {
  const length = Number($('period').value);
  const list = ofType('expense').sort((a, b) => a.date.localeCompare(b.date));
  $('summary').textContent = list.length ? `Total expense: ${money(sum(list))}` : 'No expenses to report yet.';
  if (typeof Chart === 'undefined') { $('summary').textContent += ' (Charts need internet.)'; return; }
  charts.forEach(c => c.destroy());
  charts = [['barChart', 'bar', t => t.date.slice(0, length)], ['pieChart', 'pie', t => t.category]]
    .map(([id, type, keyOf]) => {
      const g = groupBy(list, keyOf);
      return new Chart($(id), { type, data: { labels: Object.keys(g), datasets: [{ label: 'Expense (₹)', data: Object.values(g) }] } });
    });
}
$('period').onchange = renderReport;

function showPage() {
  const id = location.hash.slice(1) || 'home';
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === id));
  document.querySelectorAll('.topbar a').forEach(a => a.classList.toggle('active', a.hash === '#' + id));
  if (id === 'report') renderReport();
}

if (user) {
  data = load('data:' + user, data);
  $('auth').hidden = true;
  $('app').hidden = false;
  $('name').value = data.name;
  $('email').value = user;
  $('date').value = today();
  fillCategories();
  window.onhashchange = showPage;
  showPage();
  render();
}