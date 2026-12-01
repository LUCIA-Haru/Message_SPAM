function boot() {
  if (typeof document === 'undefined') return;

  const select = document.querySelector('#mission');
  const summary = document.querySelector('#mission-blurb');
  const blocks = document.querySelectorAll('[data-mission-fields]');

  function syncMission() {
    if (!select) return;
    const id = select.value;
    for (const block of blocks) block.hidden = block.dataset.missionFields !== id;
    const option = select.selectedOptions[0];
    if (summary && option) summary.textContent = option.dataset.summary || '';
  }

  if (select) {
    select.addEventListener('change', syncMission);
    syncMission();
  }

  const title = document.querySelector('#title');
  const slug = document.querySelector('#slug');
  const hostLink = document.querySelector('#host-link');
  if (title && slug && slug.dataset.autofill === 'on') {
    let touched = slug.value.trim() !== '';
    slug.addEventListener('input', () => {
      touched = true;
    });
    title.addEventListener('input', () => {
      if (!touched) slug.value = slugify(title.value);
    });
  }
  function syncHost() {
    if (!hostLink) return;
    const origin = (hostLink.dataset.origin || location.origin).replace(/\/+$/, '');
    const source = slug && slug.value.trim() ? slug.value : (title ? title.value : '');
    const next = slugify(source);
    hostLink.textContent = next ? `${origin}/c/${next}` : `${origin}/c/…`;
  }
  if (title) title.addEventListener('input', syncHost);
  if (slug) slug.addEventListener('input', syncHost);
  syncHost();

  const generator = document.querySelector('#gen-code');
  const bypass = document.querySelector('#bypass');
  if (generator && bypass) {
    const first = ['amber', 'quiet', 'paper', 'velvet', 'copper', 'linen', 'harbor', 'thistle', 'lantern', 'pewter'];
    const second = ['moth', 'finch', 'orbit', 'cellar', 'ticket', 'ribbon', 'cinder', 'meadow', 'kettle', 'willow'];
    generator.addEventListener('click', () => {
      const a = first[Math.floor(Math.random() * first.length)];
      const b = second[Math.floor(Math.random() * second.length)];
      bypass.value = `${a} ${b}`;
    });
  }

  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const raw = button.getAttribute('data-copy') || '/';
      const url = /^https?:\/\//i.test(raw) ? raw : new URL(raw, location.origin).href;
      const original = button.textContent;
      try {
        await Promise.race([
          navigator.clipboard.writeText(url),
          new Promise((_, reject) => {
            window.setTimeout(() => reject(new Error('timeout')), 800);
          }),
        ]);
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Copy failed';
      }
      window.setTimeout(() => {
        button.textContent = original;
      }, 1600);
    });
  });

  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      const message = form.getAttribute('data-confirm') || 'Continue?';
      if (!window.confirm(message)) event.preventDefault();
    });
  });
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
}

boot();
