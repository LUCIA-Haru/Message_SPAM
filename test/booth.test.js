import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ADMIN_PASSWORD, DEFAULT_ADMIN_USERNAME } from '../src/db.js';
import { createApp, normalizeSlug } from '../src/server.js';

await import('../public/js/stage.js');
await import('../public/js/booth.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('slug rules', () => {
  assert.equal(normalizeSlug('Fridge Note!!', ''), 'fridge-note');
  assert.equal(normalizeSlug('', 'Auto Link'), 'auto-link');
  assert.equal(normalizeSlug('a', ''), null);
  assert.equal(normalizeSlug('../etc/passwd', ''), 'etc-passwd');
});

test('booth routes', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'booth-'));
  const app = createApp({ dataDir: dir, adminPassword: DEFAULT_ADMIN_PASSWORD });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const readme = await readFile(path.join(root, 'README.md'), 'utf8');
    assert.ok(readme.includes(DEFAULT_ADMIN_PASSWORD));
    assert.ok(readme.includes(DEFAULT_ADMIN_USERNAME));

    const home = await request(base, new Map(), '/');
    const homeHtml = await home.text();
    assert.equal(home.status, 200);
    assert.match(homeHtml, /A booth for sticky little messages/);
    assert.equal(homeHtml.includes('/js/stage.js'), false);
    assert.equal(homeHtml.includes(DEFAULT_ADMIN_PASSWORD), false);

    const loggedOut = await request(base, new Map(), '/admin');
    assert.equal(loggedOut.status, 302);
    assert.equal(new URL(loggedOut.headers.get('location'), base).pathname, '/admin/login');

    const loginPage = await request(base, new Map(), '/admin/login');
    const loginHtml = await loginPage.text();
    assert.equal(loginHtml.includes(DEFAULT_ADMIN_PASSWORD), false);
    assert.match(loginHtml, /Sign in/);

    const anon = new Map();
    const bad = await login(base, anon, DEFAULT_ADMIN_USERNAME, 'wrong-password');
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /did not open the booth/);

    const admin = new Map();
    const signedIn = await login(base, admin, DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD);
    assert.equal(signedIn.status, 303);

    const board = await request(base, admin, '/admin');
    const boardHtml = await board.text();
    assert.equal(board.status, 200);
    assert.equal(board.headers.get('cache-control'), 'no-store');
    assert.match(boardHtml, /No campaigns yet/);
    for (const label of ['Dancing censor', 'Funny pose', 'Type a phrase', 'Moving target']) {
      assert.ok(boardHtml.includes(label), label);
    }
    assert.match(boardHtml, /The booth never receives video/);
    assert.equal(boardHtml.includes('beforeunload'), false);
    assert.equal(boardHtml.includes(DEFAULT_ADMIN_PASSWORD), false);

    const made = await createCampaign(base, admin, {
      title: 'Fridge note',
      body: 'I ate the last slice.',
      slug: 'fridge-note',
      mission_type: 'type-phrase',
      config_phrase: 'the curtain is a suggestion',
      bypass_code: 'nightjar quartz',
    });
    assert.equal(made.status, 303);
    const linkPath = new URL(made.headers.get('location'), base).pathname;
    assert.equal(linkPath, '/admin/campaigns/1/link');
    const linkPage = await request(base, admin, linkPath);
    const linkHtml = await linkPage.text();
    assert.equal(linkPage.status, 200);
    assert.match(linkHtml, /Public host link/);
    assert.match(linkHtml, new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/c/fridge-note`));
    assert.match(linkHtml, /nightjar quartz/);
    assert.match(linkHtml, /Fridge note/);
    assert.match(linkHtml, /anyone can open it/i);
    assert.equal(linkHtml.includes(DEFAULT_ADMIN_PASSWORD), false);

    const hosted = await request(base, admin, linkPath, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'your-name.onrender.com',
      },
    });
    const hostedHtml = await hosted.text();
    assert.equal(hosted.status, 200);
    assert.match(hostedHtml, /https:\/\/your-name\.onrender\.com\/c\/fridge-note/);
    assert.equal(hostedHtml.includes(`${base}/c/fridge-note`), false);

    const spoofed = await request(base, admin, linkPath, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'evil.example/phish',
      },
    });
    const spoofedHtml = await spoofed.text();
    assert.equal(spoofedHtml.includes('evil.example'), false);
    assert.match(spoofedHtml, new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/c/fridge-note`.replace('http:', 'https:')));

    const trapped = await request(base, new Map(), '/c/fridge-note');
    const trappedHtml = await trapped.text();
    assert.equal(trapped.status, 200);
    assert.equal(trapped.headers.get('cache-control'), 'no-store');
    assert.match(trappedHtml, /data-clearance="0"/);
    assert.match(trappedHtml, /I ate the last slice\./);
    assert.match(trappedHtml, /Type a phrase/);
    assert.match(trappedHtml, /the curtain is a suggestion/);
    assert.match(trappedHtml, /\/js\/stage\.js/);
    assert.match(trappedHtml, /is not uploaded/);
    assert.equal(trappedHtml.includes('nightjar quartz'), false);
    assert.equal(trappedHtml.includes("You're clear"), false);
    assert.equal(trappedHtml.includes(DEFAULT_ADMIN_PASSWORD), false);
    assert.doesNotMatch(trappedHtml, />(Close|Exit|Dismiss)</);

    const wrongPhrase = await request(base, new Map(), '/c/fridge-note/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { phrase: 'nope' },
    });
    assert.equal(wrongPhrase.status, 422);
    const wrongBody = await wrongPhrase.json();
    assert.equal(wrongBody.ok, false);
    assert.equal(setCookies(wrongPhrase).some((line) => line.startsWith('clearance=')), false);

    const wrongWordJar = new Map();
    const wrongWord = await request(base, wrongWordJar, '/c/fridge-note/bypass', {
      method: 'POST',
      form: { code: 'not the word' },
    });
    assert.equal(wrongWord.status, 303);
    assert.match(wrongWord.headers.get('location'), /miss=word/);
    assert.equal(setCookies(wrongWord).some((line) => line.startsWith('clearance=')), false);
    const stillStuck = await request(base, wrongWordJar, '/c/fridge-note?miss=word');
    const stillStuckHtml = await stillStuck.text();
    assert.match(stillStuckHtml, /data-clearance="0"/);
    assert.match(stillStuckHtml, /That was not the word/);

    const bypassJar = new Map();
    const spaced = await request(base, bypassJar, '/c/fridge-note/bypass', {
      method: 'POST',
      form: { code: 'nightjar   quartz' },
    });
    assert.equal(spaced.status, 303);
    assert.equal(new URL(spaced.headers.get('location'), base).pathname, '/c/fridge-note');
    const clearedHtml = await (await request(base, bypassJar, '/c/fridge-note')).text();
    assert.match(clearedHtml, /data-clearance="1"/);
    assert.match(clearedHtml, /You're clear\. Close this tab whenever you like\./);
    assert.equal(clearedHtml.includes('/js/stage.js'), false);
    assert.equal(clearedHtml.includes('That was not the word'), false);

    const phraseJar = new Map();
    const rightPhrase = await request(base, phraseJar, '/c/fridge-note/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { phrase: 'the curtain is a suggestion' },
    });
    assert.equal(rightPhrase.status, 200);
    assert.equal((await rightPhrase.json()).ok, true);
    const phrasePage = await request(base, phraseJar, '/c/fridge-note');
    assert.match(await phrasePage.text(), /data-clearance="1"/);

    await createCampaign(base, admin, {
      title: 'Dance break',
      body: 'Move until the bars leave.',
      slug: 'dance-break',
      mission_type: 'dancing-censor',
      config_motionGoal: '40',
      bypass_code: 'amber moth',
    });
    const dance = await request(base, new Map(), '/c/dance-break');
    const danceHtml = await dance.text();
    assert.match(danceHtml, /Dancing censor/);
    assert.match(danceHtml, /is not uploaded/);
    assert.match(danceHtml, /data-mission="dancing-censor"/);
    assert.equal(danceHtml.includes('amber moth'), false);

    const framed = await request(base, new Map(), '/c/dance-break/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { local: 'passed', frame: 'zzzz' },
    });
    assert.equal(framed.status, 422);
    assert.match((await framed.json()).error, /does not accept camera frames/);
    assert.equal(setCookies(framed).some((line) => line.startsWith('clearance=')), false);

    const danced = await request(base, new Map(), '/c/dance-break/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { local: 'passed' },
    });
    assert.equal(danced.status, 200);
    const dancedPage = await request(base, rememberOnly(danced), '/c/dance-break');
    assert.match(await dancedPage.text(), /data-clearance="1"/);

    await createCampaign(base, admin, {
      title: 'Peek',
      body: 'Hands on your face.',
      slug: 'peek',
      mission_type: 'funny-pose',
      config_pose: 'peekaboo',
      config_holdSeconds: '3',
      bypass_code: 'quiet cellar',
    });
    const peek = await request(base, new Map(), '/c/peek');
    const peekHtml = await peek.text();
    assert.match(peekHtml, /Funny pose/);
    assert.match(peekHtml, /Cover your face with both hands and hold still for 3 seconds/);
    assert.equal(peekHtml.includes('quiet cellar'), false);
    const posed = await request(base, new Map(), '/c/peek/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { local: 'no' },
    });
    assert.equal(posed.status, 422);
    const posedOk = await request(base, new Map(), '/c/peek/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { local: 'passed' },
    });
    assert.equal(posedOk.status, 200);

    await createCampaign(base, admin, {
      title: 'Moth hunt',
      body: 'Catch it.',
      slug: 'moth-hunt',
      mission_type: 'moving-target',
      config_hits: '5',
      bypass_code: 'paper finch',
    });
    const early = await request(base, new Map(), '/c/moth-hunt/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { hits: '1' },
    });
    assert.equal(early.status, 422);
    assert.match((await early.json()).error, /moth is still loose/);
    const caught = await request(base, new Map(), '/c/moth-hunt/complete', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      form: { hits: '5' },
    });
    assert.equal(caught.status, 200);

    const marked = await createCampaign(base, admin, {
      title: '"><script>alert(1)</script>',
      body: '<img src=x onerror=alert(1)>',
      slug: 'marked-up',
      mission_type: 'type-phrase',
      config_phrase: 'plain line',
      bypass_code: 'safe word',
    });
    assert.equal(marked.status, 303);
    const markedPage = await request(base, new Map(), '/c/marked-up');
    const markedHtml = await markedPage.text();
    assert.equal(markedHtml.includes('<script>alert'), false);
    assert.equal(markedHtml.includes('<img'), false);
    assert.match(markedHtml, /&lt;script&gt;alert/);
    assert.match(markedHtml, /&lt;img/);

    const sneaky = await request(base, new Map(), '/c/fridge-note?miss=%3Cscript%3EXSSMARKER');
    const sneakyHtml = await sneaky.text();
    assert.equal(sneakyHtml.includes('XSSMARKER'), false);
    assert.equal(sneakyHtml.includes('<script>'), false);

    const auto = await createCampaign(base, admin, {
      title: 'Auto Link',
      body: 'Slugged from the title.',
      slug: '',
      mission_type: 'type-phrase',
      config_phrase: 'auto line',
      bypass_code: 'linen kettle',
    });
    assert.equal(auto.status, 303);
    const autoPage = await request(base, new Map(), '/c/auto-link');
    assert.equal(autoPage.status, 200);
    assert.match(await autoPage.text(), /Slugged from the title/);

    const duplicate = await createCampaign(base, admin, {
      title: 'Again',
      body: 'Same link.',
      slug: 'fridge-note',
      mission_type: 'type-phrase',
      config_phrase: 'other line',
      bypass_code: 'other word',
    });
    assert.equal(duplicate.status, 400);
    assert.match(await duplicate.text(), /already taken/);

    const editPage = await request(base, admin, '/admin/campaigns/1');
    assert.equal(editPage.status, 200);
    const editHtml = await editPage.text();
    const edit = await request(base, admin, '/admin/campaigns/1', {
      method: 'POST',
      form: {
        csrf: inputValue(editHtml, 'csrf'),
        title: 'Fridge note, revised',
        body: 'The slice is gone.',
        slug: 'fridge-note',
        mission_type: 'moving-target',
        config_hits: '2',
        bypass_code: 'nightjar quartz',
      },
    });
    assert.equal(edit.status, 303);
    const revised = await request(base, new Map(), '/c/fridge-note');
    const revisedHtml = await revised.text();
    assert.match(revisedHtml, /Fridge note, revised/);
    assert.match(revisedHtml, /Moving target/);
    assert.match(revisedHtml, /data-clearance="0"/);
    assert.match(revisedHtml, /Catch the moth 2 times/);

    const missing = await request(base, new Map(), '/c/nobody-home');
    assert.equal(missing.status, 404);
    const removed = await request(base, admin, '/admin/campaigns/1/delete', {
      method: 'POST',
      form: { csrf: inputValue(editHtml, 'csrf') },
    });
    assert.equal(removed.status, 303);
    const gone = await request(base, new Map(), '/c/fridge-note');
    assert.equal(gone.status, 404);

    const stage = await request(base, new Map(), '/js/stage.js');
    const stageJs = await stage.text();
    assert.equal(stage.status, 200);
    assert.match(stageJs, /beforeunload/);
    assert.match(stageJs, /audio:\s*false/);
    assert.equal(stageJs.includes('toDataURL'), false);
    assert.equal(stageJs.includes('toBlob'), false);
    assert.equal(stageJs.includes('MediaRecorder'), false);
    for (const asset of ['/css/app.css', '/js/vision-math.js', '/js/booth.js', '/favicon.svg', '/robots.txt']) {
      const assetResponse = await request(base, new Map(), asset);
      assert.equal(assetResponse.status, 200, asset);
      await assetResponse.arrayBuffer();
    }
    const hidden = await request(base, new Map(), '/README.md');
    assert.equal(hidden.status, 404);

    const passwordPage = await request(base, admin, '/admin/password');
    const passwordHtml = await passwordPage.text();
    assert.equal(passwordHtml.includes(DEFAULT_ADMIN_PASSWORD), false);
    const rejectedPassword = await request(base, admin, '/admin/password', {
      method: 'POST',
      form: {
        csrf: inputValue(passwordHtml, 'csrf'),
        current_password: 'nope',
        new_password: 'long-enough',
        confirm_password: 'long-enough',
      },
    });
    assert.equal(rejectedPassword.status, 400);

    const changed = await request(base, admin, '/admin/password', {
      method: 'POST',
      form: {
        csrf: inputValue(passwordHtml, 'csrf'),
        current_password: DEFAULT_ADMIN_PASSWORD,
        new_password: 'booth-password',
        confirm_password: 'booth-password',
      },
    });
    assert.equal(changed.status, 303);
    const stillAdmin = await request(base, admin, '/admin');
    assert.equal(stillAdmin.status, 200);
    await stillAdmin.text();

    const oldLogin = await login(base, new Map(), DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD);
    assert.equal(oldLogin.status, 401);
    const newLogin = await login(base, new Map(), DEFAULT_ADMIN_USERNAME, 'booth-password');
    assert.equal(newLogin.status, 303);

    const signedOut = await request(base, admin, '/admin/logout', {
      method: 'POST',
      form: { csrf: inputValue(passwordHtml, 'csrf') },
    });
    assert.equal(signedOut.status, 303);
    const afterOut = await request(base, admin, '/admin');
    assert.equal(afterOut.status, 302);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    app.locals.repo.close();
    await rm(dir, { recursive: true, force: true });
  }
});

function setCookies(response) {
  return typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
}

function remember(jar, response) {
  for (const line of setCookies(response)) {
    const [pair, ...attrs] = line.split(';');
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    let cookiePath = '/';
    for (const attr of attrs) {
      const [rawKey, ...rest] = attr.split('=');
      if (rawKey.trim().toLowerCase() === 'path') cookiePath = rest.join('=').trim() || '/';
    }
    const key = `${name}|${cookiePath}`;
    if (!value) jar.delete(key);
    else jar.set(key, { name, value, path: cookiePath });
  }
  return jar;
}

function rememberOnly(response) {
  return remember(new Map(), response);
}

function cookieHeader(jar, urlPath) {
  const parts = [];
  for (const entry of jar.values()) {
    if (pathMatches(entry.path, urlPath)) parts.push(`${entry.name}=${entry.value}`);
  }
  return parts.join('; ');
}

function pathMatches(cookiePath, urlPath) {
  if (cookiePath === urlPath) return true;
  if (!urlPath.startsWith(cookiePath)) return false;
  if (cookiePath.endsWith('/')) return true;
  return urlPath[cookiePath.length] === '/';
}

async function request(base, jar, urlPath, { method = 'GET', form, headers = {} } = {}) {
  const pathOnly = urlPath.split('?')[0];
  const h = { ...headers };
  const cookie = cookieHeader(jar, pathOnly);
  if (cookie) h.Cookie = cookie;
  let body;
  if (form) {
    body = new URLSearchParams(form);
    if (!h['Content-Type']) h['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  const response = await fetch(new URL(urlPath, base), {
    method,
    headers: h,
    body,
    redirect: 'manual',
  });
  remember(jar, response);
  return response;
}

async function login(base, jar, username, password) {
  const page = await request(base, jar, '/admin/login');
  const html = await page.text();
  return request(base, jar, '/admin/login', {
    method: 'POST',
    form: { csrf: inputValue(html, 'csrf'), username, password },
  });
}

async function createCampaign(base, jar, fields) {
  const page = await request(base, jar, '/admin/campaigns/new');
  const html = await page.text();
  return request(base, jar, '/admin/campaigns', {
    method: 'POST',
    form: { csrf: inputValue(html, 'csrf'), ...fields },
  });
}

function inputValue(html, name) {
  const match = html.match(new RegExp(`name="${name}" value="([^"]*)"`));
  if (!match) throw new Error(`missing ${name}`);
  return match[1];
}
