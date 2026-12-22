document.getElementById('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = document.getElementById('error');
  box.hidden = true;
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(e.target))),
    });
    if (res.ok) return location.assign('/dashboard.html');
    box.textContent = (await res.json()).error;
  } catch {
    box.textContent = 'اتصال به سرور برقرار نشد.';
  }
  box.hidden = false;
});
