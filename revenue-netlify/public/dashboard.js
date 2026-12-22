const $ = (id) => document.getElementById(id);
const FIELDS = { forecast: 'forecast_amount', q1: 'q1_amount', q2: 'q2_amount', q3: 'q3_amount', q4: 'q4_amount' };
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
let data;

async function api(path, body) {
  const res = await fetch('/api/' + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (res.status === 401) { location.assign('/'); throw new Error('unauthorized'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'خطای سرور');
  return out;
}
function notify(message, isError) {
  for (const id of ['msg', 'err']) $(id).classList.add('hidden');
  if (!message) return;
  const box = $(isError ? 'err' : 'msg');
  box.textContent = message;
  box.classList.remove('hidden');
  box.scrollIntoView({ block: 'nearest' });
}
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const option = (value, label) => new Option(label, value);

function renderTable() {
  const body = $('report').tBodies[0];
  body.textContent = '';
  const sums = [0, 0, 0, 0, 0];
  const pct = (total, forecast) => (forecast > 0 ? Math.round((total / forecast) * 10000) / 100 : 0) + '%';
  const addRow = (cells, className) => {
    const tr = body.insertRow();
    tr.className = className || '';
    for (const c of cells) tr.insertCell().textContent = c;
    return tr;
  };
  data.rows.forEach((r, i) => {
    const v = Object.values(FIELDS).map((k) => Number(r[k]));
    v.forEach((n, j) => (sums[j] += n));
    const total = v[1] + v[2] + v[3] + v[4];
    addRow([i + 1, r.code, r.description, r.category, ...v.map((n) => fmt.format(n)), fmt.format(total), pct(total, v[0])])
      .cells[2].className = 'desc';
  });
  const total = sums[1] + sums[2] + sums[3] + sums[4];
  const label = data.user.role === 'admin' ? 'مجموعه کل عواید (ثابت و غیر ثابت)' : 'مجموعه کل عواید ثبت‌شده این موقعیت';
  addRow([label, ...sums.map((n) => fmt.format(n)), fmt.format(total), pct(total, sums[0])], 'total-row')
    .cells[0].colSpan = 4;
}

function fillCodeDetails() {
  const codeId = $('code_select').value;
  const code = data.codes.find((c) => String(c.id) === codeId);
  const saved = data.rows.find((r) => String(r.code_id) === codeId);
  $('code_desc').value = code?.description || '';
  $('code_cat').value = code?.category || '';
  for (const [input, column] of Object.entries(FIELDS)) $(input).value = saved ? saved[column] : 0;
}

async function load() {
  const filter = $('filter_user').value || 'all';
  data = await api('dashboard?filter_user=' + encodeURIComponent(filter));
  const admin = data.user.role === 'admin';
  $('who').textContent = data.user.full_name;
  $('where').textContent = data.user.location_name;
  show('admin-panel', admin);
  show('user-panel', !admin);
  show('filter-wrap', admin);
  $('report-title').textContent = (admin ? 'گزارش عواید' : 'گزارش ثبت‌شده موقعیت: ' + data.user.location_name) + ` (سال مالی ${data.year})`;
  if (admin) {
    $('filter_user').replaceChildren(
      option('all', '-- گزارش توحیدی کل موقعیت‌ها --'),
      ...data.users.map((u) => option(u.id, `${u.location_name} (${u.username} - ${u.full_name})`)));
    $('filter_user').value = filter;
    const u = data.users.find((x) => String(x.id) === filter);
    show('edit-card', !!u);
    if (u) {
      $('edit_user_id').value = u.id;
      $('edit_location_name').value = u.location_name;
      $('edit_full_name').value = u.full_name;
    }
  } else {
    const selected = $('code_select').value;
    $('code_select').replaceChildren($('code_select').options[0],
      ...data.codes.map((c) => option(c.id, `${c.code} - ${c.description}`)));
    $('code_select').value = selected;
    fillCodeDetails();
  }
  renderTable();
}

// Run an action, show the result, and block double submission.
async function run(button, action) {
  notify();
  button.disabled = true;
  try { await action(); } catch (e) { notify(e.message, true); } finally { button.disabled = false; }
}
for (const id of ['save-revenue', 'add-user', 'update-location']) {
  $(id).addEventListener('submit', (e) => {
    e.preventDefault();
    run(e.submitter || e.target.querySelector('button'), async () => {
      const { message } = await api(id, Object.fromEntries(new FormData(e.target)));
      if (id === 'add-user') e.target.reset();
      if (id === 'update-location') $('edit_password').value = '';
      await load();
      notify(message);
    });
  });
}

function download(content, type, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF', content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Quote every cell and neutralise leading = + - @ so Excel never runs it as a formula.
const csvCell = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

$('generate').addEventListener('click', (e) => run(e.target, async () => {
  const all = [];
  try {
    let done = false;
    while (!done) {
      const out = await api('generate-passwords', {});
      all.push(...out.created);
      done = out.done;
      notify(`${all.length} رمز ساخته شد...`);
    }
  } finally {
    // Save whatever was created, even if a later batch failed.
    if (all.length) {
      const rows = [['username', 'location', 'password'], ...all.map((u) => [u.username, u.location_name, u.password])];
      download(rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8', 'passwords.csv');
    }
  }
  notify(all.length ? `${all.length} رمز ساخته شد. فایل passwords.csv را در جای امن نگه دارید.` : 'همه موقعیت‌ها از قبل رمز دارند.');
}));
$('export').addEventListener('click', () =>
  download('<meta charset="UTF-8">' + $('report').outerHTML.replace('<table', '<table dir="rtl" border="1"'),
    'application/vnd.ms-excel', data.user.role === 'admin' ? 'Gozaresh_Tawhidi.xls' : 'Gozaresh_Location.xls'));
$('filter_user').addEventListener('change', () => load().catch((e) => notify(e.message, true)));
$('code_select').addEventListener('change', fillCodeDetails);
$('logout').addEventListener('click', async () => { await api('logout', {}); location.assign('/'); });
load().catch((e) => notify(e.message, true));
