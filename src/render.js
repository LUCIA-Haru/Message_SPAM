import { CAMERA_PROMISE, defaultConfig, missionById, MISSIONS } from './missions.js';

const NOTICES = {
  saved: 'Saved.',
  removed: 'Campaign removed.',
  password: 'Password updated.',
};

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shell({ title, bodyClass, body, scripts = [], attrs = '' }) {
  const scriptTags = scripts
    .map((src) => `<script type="module" src="${esc(src)}"></script>`)
    .join('');
  const extra = attrs ? ` ${attrs}` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${esc(title)}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/css/app.css">
</head>
<body class="${esc(bodyClass)}"${extra}>
${body}
${scriptTags}
</body>
</html>`;
}

function nav(current) {
  const items = [
    ['/admin', 'Board'],
    ['/admin/campaigns/new', 'New campaign'],
    ['/admin/password', 'Password'],
  ];
  return items
    .map(([href, label]) => {
      const currentAttr = href === current ? ' aria-current="page"' : '';
      return `<a href="${href}"${currentAttr}>${label}</a>`;
    })
    .join('');
}

function boothShell({ title, current, csrf, body }) {
  return shell({
    title,
    bodyClass: 'booth',
    scripts: ['/js/booth.js'],
    body: `<aside class="booth-side">
      <a class="brand" href="/admin">Message Spam</a>
      <p class="side-note">Campaigns decide the message on a public link and which mission that page contains.</p>
      <nav class="side-nav">${nav(current)}</nav>
      <form method="post" action="/admin/logout" class="signout">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <button type="submit">Sign out</button>
      </form>
    </aside>
    <div class="booth-main">${body}</div>`,
  });
}

function errorList(errors) {
  if (!errors?.length) return '';
  return `<div class="form-error" role="alert"><ul>${errors.map((error) => `<li>${esc(error)}</li>`).join('')}</ul></div>`;
}

function noticeBanner(notice) {
  const text = NOTICES[notice];
  if (!text) return '';
  return `<p class="notice" role="status">${esc(text)}</p>`;
}

function catalog() {
  const items = MISSIONS.map((mission) => {
    const settings = mission.fields.map((field) => field.label).join(', ');
    return `<li>
      <h3>${esc(mission.label)}</h3>
      <p>${esc(mission.summary)}</p>
      <p class="settings">Settings: ${esc(settings)}</p>
    </li>`;
  }).join('');
  return `<section class="catalog">
    <h2>Mission catalog</h2>
    <p>The public page runs only the mission selected on a campaign. This is the whole menu.</p>
    <ol>${items}</ol>
    <p class="promise">${esc(CAMERA_PROMISE)}</p>
  </section>`;
}

export function homePage() {
  return shell({
    title: 'Message Spam',
    bodyClass: 'door',
    body: `<main class="door-card">
      <p class="eyebrow">Message Spam</p>
      <h1>A booth for sticky little messages.</h1>
      <p>Someone has to give you the link. This door does not open onto a campaign.</p>
      <a class="button" href="/admin/login">Operator booth</a>
    </main>`,
  });
}

export function loginPage({ csrf, error = '', username = '' }) {
  return shell({
    title: 'Sign in · Message Spam',
    bodyClass: 'door',
    body: `<main class="door-card">
      <p class="eyebrow">Operator booth</p>
      <h1>Sign in</h1>
      <p>For the person running the campaigns.</p>
      ${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ''}
      <form method="post" action="/admin/login" class="stack">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label>Name <input name="username" autocomplete="username" required maxlength="64" value="${esc(username)}"></label>
        <label>Password <input type="password" name="password" autocomplete="current-password" required></label>
        <button class="button" type="submit">Open</button>
      </form>
    </main>`,
  });
}

export function plainPage({ title, message }) {
  return shell({
    title: `${title} · Message Spam`,
    bodyClass: 'door',
    body: `<main class="door-card">
      <p class="eyebrow">Message Spam</p>
      <h1>${esc(title)}</h1>
      <p>${esc(message)}</p>
      <p><a href="/">Back to the door</a></p>
    </main>`,
  });
}

function presentCampaign(row) {
  let config = {};
  try {
    config = JSON.parse(row.mission_config);
  } catch {
    config = {};
  }
  return { ...row, config };
}

export function boardPage({ csrf, campaigns, origin, notice }) {
  const cards = campaigns.length
    ? `<ul class="campaigns">${campaigns.map((row) => campaignCard(presentCampaign(row), origin, csrf)).join('')}</ul>`
    : `<p class="empty">No campaigns yet. The board is bare.</p>`;
  return boothShell({
    title: 'Board · Message Spam',
    current: '/admin',
    csrf,
    body: `<header class="page-head">
        <div>
          <p class="eyebrow">Board</p>
          <h1>Campaigns</h1>
        </div>
        <a class="button" href="/admin/campaigns/new">New campaign</a>
      </header>
      ${noticeBanner(notice)}
      ${cards}
      ${catalog()}`,
  });
}

function campaignCard(campaign, origin, csrf) {
  const mission = missionById(campaign.mission_type);
  const label = mission ? mission.label : campaign.mission_type;
  const href = `/c/${campaign.slug}`;
  const absolute = `${origin}${href}`;
  return `<li class="campaign-card">
    <div>
      <h2>${esc(campaign.title)}</h2>
      <p class="mission-pill">${esc(label)}</p>
    </div>
    <p class="linkline"><a href="${esc(href)}">${esc(absolute)}</a></p>
    <p><button type="button" class="ghost" data-copy="${esc(absolute)}">Copy link</button></p>
    <p class="bypass"><span>Bypass word</span> <code>${esc(campaign.bypass_code)}</code></p>
    <div class="row-actions">
      <a href="/admin/campaigns/${campaign.id}">Edit</a>
      <form method="post" action="/admin/campaigns/${campaign.id}/delete" data-confirm="Remove this campaign from the board?">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <button type="submit" class="text-button">Remove</button>
      </form>
    </div>
  </li>`;
}

function storedConfig(draft) {
  if (draft.config && typeof draft.config === 'object' && !Array.isArray(draft.config)) {
    return draft.config;
  }
  const raw = draft.mission_config;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  return {};
}

function configFields(selectedId, config) {
  return MISSIONS.map((mission) => {
    const hidden = mission.id === selectedId ? '' : ' hidden';
    const inputs = mission.fields
      .map((field) => {
        const value = config?.[field.key] == null || config[field.key] === '' ? field.default : config[field.key];
        return fieldControl(field, value);
      })
      .join('');
    return `<div class="mission-fields" data-mission-fields="${esc(mission.id)}"${hidden}>${inputs}</div>`;
  }).join('');
}

function fieldControl(field, value) {
  const name = `config_${field.key}`;
  const hint = field.hint ? `<small>${esc(field.hint)}</small>` : '';
  if (field.type === 'select') {
    const options = field.options
      .map((option) => {
        const selected = option.value === value ? ' selected' : '';
        return `<option value="${esc(option.value)}"${selected}>${esc(option.label)}</option>`;
      })
      .join('');
    return `<label>${esc(field.label)} <select name="${esc(name)}">${options}</select>${hint}</label>`;
  }
  if (field.type === 'number') {
    return `<label>${esc(field.label)} <input type="number" name="${esc(name)}" value="${esc(value)}" min="${esc(field.min)}" max="${esc(field.max)}" step="1">${hint}</label>`;
  }
  return `<label>${esc(field.label)} <input type="text" name="${esc(name)}" value="${esc(value)}" maxlength="${esc(field.maxLength || 160)}">${hint}</label>`;
}

export function linkPage({ csrf, campaign, origin }) {
  const mission = missionById(campaign.mission_type);
  const label = mission ? mission.label : campaign.mission_type;
  const url = `${origin}/c/${campaign.slug}`;
  return boothShell({
    title: 'Public link · Message Spam',
    current: '',
    csrf,
    body: `<header class="page-head">
        <div>
          <p class="eyebrow">Generated</p>
          <h1>Public host link</h1>
        </div>
      </header>
      <p>This is the link for <strong>${esc(campaign.title)}</strong>. It is a page under this booth’s address, so anyone can open it any time the booth is hosted. No sign-in.</p>
      <p class="host-link" id="public-host-link">${esc(url)}</p>
      <p class="row-actions">
        <button type="button" class="button" data-copy="${esc(url)}">Copy public link</button>
        <a href="/c/${esc(campaign.slug)}">Open it</a>
      </p>
      <p class="mission-pill">${esc(label)}</p>
      <p class="bypass"><span>Bypass word</span> <code>${esc(campaign.bypass_code)}</code></p>
      <p class="side-note">The public page shows the message and this mission. It lets someone leave cleanly only after the mission, or after they offer the bypass word. The word is not printed on that page.</p>
      <p><a href="/admin">Back to the board</a></p>`,
  });
}

export function campaignFormPage({ csrf, draft, errors = [], editing = false, origin = '' }) {
  const missionType = missionById(draft.mission_type) ? draft.mission_type : MISSIONS[0].id;
  const mission = missionById(missionType);
  const config = { ...defaultConfig(mission), ...storedConfig(draft) };
  const action = editing ? `/admin/campaigns/${draft.id}` : '/admin/campaigns';
  const options = MISSIONS.map((item) => {
    const selected = item.id === missionType ? ' selected' : '';
    return `<option value="${esc(item.id)}" data-summary="${esc(item.summary)}"${selected}>${esc(item.label)}</option>`;
  }).join('');
  return boothShell({
    title: `${editing ? 'Edit campaign' : 'New campaign'} · Message Spam`,
    current: editing ? '' : '/admin/campaigns/new',
    csrf,
    body: `<header class="page-head">
        <div>
          <p class="eyebrow">${editing ? 'Edit' : 'New'}</p>
          <h1>${editing ? 'Edit campaign' : 'New campaign'}</h1>
        </div>
      </header>
      ${errorList(errors)}
      <form method="post" action="${action}" class="stack campaign-form" id="campaign-form">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label>Title <input id="title" name="title" required maxlength="120" value="${esc(draft.title || '')}" placeholder="Left on the fridge"></label>
        <label>Message <textarea name="body" required maxlength="4000" placeholder="I ate the last slice. Dance it off.">${esc(draft.body || '')}</textarea></label>
        <label>Public link
          <span class="slug-row"><span>/c/</span><input id="slug" name="slug" maxlength="48" value="${esc(draft.slug || '')}" placeholder="leave blank to generate" data-autofill="${editing ? 'off' : 'on'}"></span>
        </label>
        <p class="host-preview">Public host link <code id="host-link" data-origin="${esc(origin)}">${esc(origin)}/c/${esc(draft.slug || '…')}</code></p>
        <label>Mission
          <select name="mission_type" id="mission">${options}</select>
        </label>
        <p id="mission-blurb">${esc(mission.summary)}</p>
        ${configFields(missionType, config)}
        <label>Bypass word
          <input id="bypass" name="bypass_code" required maxlength="48" value="${esc(draft.bypass_code || '')}" placeholder="two quiet words" autocomplete="off">
        </label>
        <p><button type="button" class="ghost" id="gen-code">Generate a word</button></p>
        <p class="side-note">Visitors can leave the public page cleanly only after the mission, or after they offer this word. The word is not printed on that page.</p>
        <button class="button" type="submit">${editing ? 'Save changes' : 'Create campaign'}</button>
      </form>
      ${catalog()}`,
  });
}

export function passwordPage({ csrf, errors = [], notice }) {
  return boothShell({
    title: 'Password · Message Spam',
    current: '/admin/password',
    csrf,
    body: `<header class="page-head">
        <div>
          <p class="eyebrow">Operator</p>
          <h1>Password</h1>
        </div>
      </header>
      ${noticeBanner(notice)}
      ${errorList(errors)}
      <p class="side-note">The seeded password is written in the README, not on the sign-in screen. Change it here.</p>
      <form method="post" action="/admin/password" class="stack narrow">
        <input type="hidden" name="csrf" value="${esc(csrf)}">
        <label>Current password <input type="password" name="current_password" autocomplete="current-password" required></label>
        <label>New password <input type="password" name="new_password" autocomplete="new-password" required minlength="8"></label>
        <label>Confirm <input type="password" name="confirm_password" autocomplete="new-password" required minlength="8"></label>
        <button class="button" type="submit">Update password</button>
      </form>`,
  });
}

export function publicPage({ campaign, cleared, miss }) {
  const mission = missionById(campaign.mission_type);
  const config = campaign.config || {};
  const missText = miss || '';
  const missionBlock = cleared ? '' : missionSection(campaign, mission, config);
  const whisper = cleared ? '' : whisperForm(campaign.slug, missText);
  const script = cleared ? [] : ['/js/stage.js'];
  return shell({
    title: campaign.title,
    bodyClass: 'stage',
    scripts: script,
    attrs: dataAttrs(campaign, config, cleared),
    body: `<header class="mast"><span>Message Spam</span><span>Local broadcast</span></header>
    <main>
      ${cleared ? '<p class="clearance">You\'re clear. Close this tab whenever you like.</p>' : ''}
      ${missText ? `<p class="miss" role="alert">${esc(missText)}</p>` : ''}
      <p class="eyebrow">A message is stuck to this link</p>
      <h1>${esc(campaign.title)}</h1>
      <article class="message">${esc(campaign.body)}</article>
      ${missionBlock}
    </main>
    <footer class="stage-foot">
      <p class="honest">This is a web page. If you allow the camera, the picture stays in this browser and is not uploaded. You can leave cleanly after the mission, or by offering the word you were given.</p>
      ${whisper}
    </footer>`,
  });
}

function dataAttrs(campaign, config, cleared) {
  return `data-clearance="${cleared ? '1' : '0'}" data-slug="${esc(campaign.slug)}" data-mission="${esc(campaign.mission_type)}" data-config="${esc(JSON.stringify(config))}"`;
}

function missionSection(campaign, mission, config) {
  if (!mission) {
    return `<section class="mission"><h2>Missing mission</h2><p>This campaign points at a mission the booth no longer has. The word you were given still works.</p></section>`;
  }
  const hint = mission.publicHint(config);
  let extra = `<div id="mission-root"></div>
    <noscript><p>This mission runs in the page and needs JavaScript. The word you were given still works without it.</p></noscript>`;
  if (mission.id === 'type-phrase') {
    extra = `<form method="post" action="/c/${esc(campaign.slug)}/complete" class="stack">
      <label for="phrase">Type this line exactly</label>
      <p class="prompt">${esc(config.phrase || '')}</p>
      <input id="phrase" name="phrase" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="160" required>
      <button class="paper-button" type="submit">Say it back</button>
    </form>`;
  }
  return `<section class="mission" aria-labelledby="mission-title">
    <p class="eyebrow">Mission</p>
    <h2 id="mission-title">${esc(mission.label)}</h2>
    <p>${esc(hint)}</p>
    ${extra}
  </section>`;
}

function whisperForm(slug, missText) {
  const open = missText.startsWith('That was not the word') ? ' open' : '';
  return `<details class="whisper"${open}>
    <summary aria-label="A word you were given">※</summary>
    <form method="post" action="/c/${esc(slug)}/bypass" class="stack">
      <label for="code">The word you were given</label>
      <input id="code" name="code" autocomplete="off" maxlength="48" required>
      <button class="paper-button" type="submit">Offer it</button>
    </form>
  </details>`;
}
