(() => {
  const key = 'gaudo.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let preference = 'auto';
  try { const saved = localStorage.getItem(key); if (['auto', 'light', 'dark'].includes(saved)) preference = saved; } catch {}
  const apply = () => {
    const theme = preference === 'auto' ? (system.matches ? 'dark' : 'light') : preference;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  };
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('theme-mode');
    if (!select) return;
    select.value = preference;
    select.addEventListener('change', () => {
      preference = select.value;
      try { localStorage.setItem(key, preference); } catch {}
      apply();
    });
    window.addEventListener('storage', event => {
      if (event.key !== key) return;
      preference = ['light', 'dark'].includes(event.newValue) ? event.newValue : 'auto';
      select.value = preference;
      apply();
    });
  });
})();
