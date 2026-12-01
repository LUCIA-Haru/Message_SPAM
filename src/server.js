import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { DUMMY_PASSWORD_HASH, hashPassword, randomToken, sameText, sameToken, verifyPassword } from './auth.js';
import { openDatabase } from './db.js';
import { missionById, readConfig } from './missions.js';
import * as render from './render.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRAME_KEYS = ['frame', 'image', 'video', 'photo', 'blob'];
const MISS = {
  word: 'That was not the word.',
  phrase: 'Not that line. Type it exactly.',
  hits: 'The moth is still loose.',
  pose: 'The pose has not held long enough.',
  motion: 'Keep moving. The censors are unconvinced.',
  frame: 'This page does not accept camera frames.',
  mission: 'That mission is not finished.',
};

export function createApp({ dataDir = path.join(ROOT, 'data'), adminPassword } = {}) {
  const repo = openDatabase(dataDir, { adminPassword });
  const attempts = new Map();
  const app = express();
  app.disable('x-powered-by');
  // Free hosts put this app behind one proxy. Trust that hop so the
  // generated link uses the public https domain, not the internal address.
  app.set('trust proxy', 1);
  app.locals.repo = repo;
  app.locals.db = repo.db;

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self'",
        "media-src 'self' blob:",
        "style-src 'self'",
        "script-src 'self'",
        "connect-src 'self'",
        "form-action 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
      ].join('; '),
    );
    next();
  });

  app.use(express.static(path.join(ROOT, 'public'), { index: false }));
  app.use(express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 40 }));
  app.use((req, _res, next) => {
    if (!req.body || typeof req.body !== 'object') req.body = {};
    next();
  });

  app.get('/', (_req, res) => {
    sendHtml(res, 200, render.homePage());
  });

  app.get('/admin/login', (req, res) => {
    if (loadSession(repo, req)) return res.redirect(303, '/admin');
    const csrf = randomToken(24);
    setCookie(res, 'booth_login', csrf, { path: '/admin' });
    sendHtml(res, 200, render.loginPage({ csrf }));
  });

  app.post('/admin/login', (req, res) => {
    const cookies = readCookies(req);
    const csrf = String(req.body.csrf ?? '');
    if (!sameToken(csrf, cookies.booth_login || '')) {
      return sendHtml(res, 403, render.plainPage({
        title: 'Forbidden',
        message: 'The booth refused that form. Reload and try again.',
      }));
    }
    const ip = req.ip || req.socket?.remoteAddress || 'local';
    if (rateLimited(attempts, ip)) {
      return sendHtml(res, 429, render.loginPage({
        csrf,
        error: 'Too many tries. Wait a few minutes.',
      }));
    }
    const username = String(req.body.username ?? '').trim().slice(0, 64);
    const password = String(req.body.password ?? '');
    const user = repo.userByUsername(username);
    const match = verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH);
    if (!user || !match) {
      noteFailure(attempts, ip);
      return sendHtml(res, 401, render.loginPage({
        csrf,
        error: 'That did not open the booth.',
        username,
      }));
    }
    clearFailures(attempts, ip);
    const session = repo.createSession(user.id);
    setCookie(res, 'booth_session', session.id, { path: '/admin', maxAge: 7 * 24 * 60 * 60 * 1000 });
    return res.redirect(303, '/admin');
  });

  app.post('/admin/logout', (req, res) => {
    const session = loadSession(repo, req);
    if (!session) return res.redirect(303, '/admin/login');
    if (!assertCsrf(req, res, session)) return;
    repo.deleteSession(session.id);
    res.clearCookie('booth_session', { path: '/admin' });
    return res.redirect(303, '/admin/login');
  });

  app.use('/admin', (req, res, next) => {
    if (req.path === '/login') return next();
    const session = loadSession(repo, req);
    if (!session) return res.redirect(302, '/admin/login');
    req.session = session;
    next();
  });

  app.get('/admin', (req, res) => {
    sendHtml(res, 200, render.boardPage({
      csrf: req.session.csrf,
      campaigns: repo.campaigns(),
      origin: publicOrigin(req),
      notice: req.query.notice,
    }));
  });

  app.get('/admin/campaigns/new', (req, res) => {
    sendHtml(res, 200, render.campaignFormPage({
      csrf: req.session.csrf,
      draft: { mission_type: 'dancing-censor' },
      origin: publicOrigin(req),
    }));
  });

  app.post('/admin/campaigns', (req, res) => {
    if (!assertCsrf(req, res, req.session)) return;
    const { errors, value, draft } = validateCampaign(req.body, repo, null);
    if (errors.length) {
      return sendHtml(res, 400, render.campaignFormPage({
        csrf: req.session.csrf,
        draft,
        errors,
        origin: publicOrigin(req),
      }));
    }
    const id = repo.insertCampaign(value);
    return res.redirect(303, `/admin/campaigns/${id}/link`);
  });

  app.get('/admin/campaigns/:id/link', (req, res) => {
    const campaign = campaignByParam(repo, req.params.id);
    if (!campaign) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'That campaign is not on the board.',
      }));
    }
    sendHtml(res, 200, render.linkPage({
      csrf: req.session.csrf,
      campaign: present(campaign),
      origin: publicOrigin(req),
    }));
  });

  app.get('/admin/campaigns/:id', (req, res) => {
    const campaign = campaignByParam(repo, req.params.id);
    if (!campaign) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'That campaign is not on the board.',
      }));
    }
    sendHtml(res, 200, render.campaignFormPage({
      csrf: req.session.csrf,
      draft: present(campaign),
      editing: true,
      origin: publicOrigin(req),
    }));
  });

  app.post('/admin/campaigns/:id', (req, res) => {
    if (!assertCsrf(req, res, req.session)) return;
    const existing = campaignByParam(repo, req.params.id);
    if (!existing) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'That campaign is not on the board.',
      }));
    }
    const { errors, value, draft } = validateCampaign(req.body, repo, existing);
    if (errors.length) {
      return sendHtml(res, 400, render.campaignFormPage({
        csrf: req.session.csrf,
        draft: { ...draft, id: existing.id },
        errors,
        editing: true,
        origin: publicOrigin(req),
      }));
    }
    repo.updateCampaign(existing.id, value, existing.slug);
    return res.redirect(303, `/admin/campaigns/${existing.id}/link`);
  });

  app.post('/admin/campaigns/:id/delete', (req, res) => {
    if (!assertCsrf(req, res, req.session)) return;
    const existing = campaignByParam(repo, req.params.id);
    if (!existing) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'That campaign is not on the board.',
      }));
    }
    repo.deleteCampaign(existing.id);
    return res.redirect(303, '/admin?notice=removed');
  });

  app.get('/admin/password', (req, res) => {
    sendHtml(res, 200, render.passwordPage({
      csrf: req.session.csrf,
      notice: req.query.notice,
    }));
  });

  app.post('/admin/password', (req, res) => {
    if (!assertCsrf(req, res, req.session)) return;
    const current = String(req.body.current_password ?? '');
    const next = String(req.body.new_password ?? '');
    const confirm = String(req.body.confirm_password ?? '');
    const user = repo.userById(req.session.user_id);
    const errors = [];
    if (!user || !verifyPassword(current, user.password_hash)) {
      errors.push('That is not the current password.');
    }
    if (next.length < 8 || next.length > 200) {
      errors.push('Use a new password of at least 8 characters.');
    }
    if (next !== confirm) errors.push('The confirmation does not match.');
    if (errors.length) {
      return sendHtml(res, 400, render.passwordPage({ csrf: req.session.csrf, errors }));
    }
    repo.updatePassword(user.id, hashPassword(next));
    return res.redirect(303, '/admin/password?notice=password');
  });

  app.get('/c/:slug', (req, res) => {
    const campaign = repo.campaignBySlug(req.params.slug);
    if (!campaign) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'This link does not lead anywhere.',
      }));
    }
    const missKey = String(req.query.miss || '');
    sendHtml(res, 200, render.publicPage({
      campaign: present(campaign),
      cleared: hasClearance(repo, req, campaign.slug),
      miss: MISS[missKey] || '',
    }));
  });

  app.post('/c/:slug/complete', (req, res) => {
    const campaign = repo.campaignBySlug(req.params.slug);
    if (!campaign) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'This link does not lead anywhere.',
      }));
    }
    if (hasFrame(req.body)) return deny(req, res, campaign.slug, 'frame');
    const config = parseConfig(campaign.mission_config);
    const verdict = judge(campaign.mission_type, config, req.body);
    if (!verdict.ok) return deny(req, res, campaign.slug, verdict.miss);
    grant(repo, res, campaign.slug, 'mission');
    return allow(req, res, campaign.slug);
  });

  app.post('/c/:slug/bypass', (req, res) => {
    const campaign = repo.campaignBySlug(req.params.slug);
    if (!campaign) {
      return sendHtml(res, 404, render.plainPage({
        title: 'Not found',
        message: 'This link does not lead anywhere.',
      }));
    }
    if (hasFrame(req.body)) return deny(req, res, campaign.slug, 'frame');
    const code = String(req.body.code ?? '').replace(/\s+/g, ' ').trim();
    if (!sameText(code, campaign.bypass_code)) return deny(req, res, campaign.slug, 'word');
    grant(repo, res, campaign.slug, 'bypass');
    return allow(req, res, campaign.slug);
  });

  app.use((req, res) => {
    sendHtml(res, 404, render.plainPage({
      title: 'Not found',
      message: 'This link does not lead anywhere.',
    }));
  });

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    console.error(err);
    const status = err.status === 413 || err.type === 'entity.too.large' ? 413 : 500;
    const message = status === 413
      ? 'That form was too big.'
      : 'The booth hiccuped. Try that again.';
    sendHtml(res, status, render.plainPage({
      title: status === 413 ? 'Too large' : 'Something broke',
      message,
    }));
  });

  return app;
}

function judge(type, config, body) {
  if (type === 'type-phrase') {
    return { ok: String(body.phrase ?? '') === String(config.phrase ?? ''), miss: 'phrase' };
  }
  if (type === 'moving-target') {
    return { ok: Number(body.hits) >= Number(config.hits), miss: 'hits' };
  }
  if (type === 'dancing-censor') {
    return { ok: body.local === 'passed', miss: 'motion' };
  }
  if (type === 'funny-pose') {
    return { ok: body.local === 'passed', miss: 'pose' };
  }
  return { ok: false, miss: 'mission' };
}

function allow(req, res, slug) {
  if (wantsJson(req)) return res.status(200).json({ ok: true });
  return res.redirect(303, `/c/${slug}`);
}

function deny(req, res, slug, miss) {
  const error = MISS[miss] || MISS.mission;
  if (wantsJson(req)) return res.status(422).json({ ok: false, error });
  return res.redirect(303, `/c/${slug}?miss=${miss}`);
}

function grant(repo, res, slug, via) {
  const token = repo.insertPass(slug, via);
  setCookie(res, 'clearance', token, {
    path: `/c/${slug}`,
    maxAge: 14 * 24 * 60 * 60 * 1000,
  });
}

function hasClearance(repo, req, slug) {
  const token = readCookies(req).clearance;
  if (!token || !/^[a-f0-9]+$/i.test(token)) return false;
  return Boolean(repo.pass(token, slug));
}

function hasFrame(body) {
  return FRAME_KEYS.some((key) => {
    const value = body?.[key];
    return value != null && String(value) !== '';
  });
}

function wantsJson(req) {
  return (req.get('accept') || '').includes('application/json');
}

function present(row) {
  return { ...row, config: parseConfig(row.mission_config) };
}

function parseConfig(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function campaignByParam(repo, raw) {
  if (!/^\d+$/.test(String(raw))) return null;
  return repo.campaign(Number(raw));
}

function validateCampaign(body, repo, existing) {
  const titleRaw = String(body.title ?? '').trim();
  const messageRaw = String(body.body ?? '').trim();
  const slugRaw = String(body.slug ?? '').trim();
  const mission = missionById(body.mission_type);
  const bypassRaw = String(body.bypass_code ?? '');
  const bypass = cleanBypass(bypassRaw);
  const slug = normalizeSlug(slugRaw, titleRaw);
  const errors = [];
  if (!titleRaw || titleRaw.length > 120) {
    errors.push('Give the campaign a title (120 characters or fewer).');
  }
  if (!messageRaw || messageRaw.length > 4000) {
    errors.push('Write a message (4000 characters or fewer).');
  }
  if (!slug) errors.push('The public link needs 2–48 letters, numbers, or hyphens.');
  if (!mission) errors.push('Pick a mission from the catalog.');
  if (!bypass) errors.push('Set a bypass word between 2 and 48 characters.');
  const chosen = mission || missionById('dancing-censor');
  const missionConfig = readConfig(chosen, body);
  if (slug) {
    const taken = repo.campaignBySlug(slug);
    if (taken && taken.id !== existing?.id) errors.push('That public link is already taken.');
  }
  const draft = {
    title: titleRaw.slice(0, 120),
    body: messageRaw.slice(0, 4000),
    slug: (slugRaw || slug || '').slice(0, 48),
    mission_type: mission ? mission.id : 'dancing-censor',
    mission_config: missionConfig,
    bypass_code: bypass || bypassRaw.replace(/\s+/g, ' ').trim().slice(0, 48),
  };
  return {
    errors,
    draft,
    value: errors.length
      ? null
      : {
          title: titleRaw,
          body: messageRaw,
          slug,
          mission_type: mission.id,
          mission_config: missionConfig,
          bypass_code: bypass,
        },
  };
}

export function normalizeSlug(input, fallbackTitle) {
  const source = String(input ?? '').trim() || String(fallbackTitle ?? '');
  const slug = source
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  if (slug.length < 2 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return slug;
}

function cleanBypass(value) {
  const cleaned = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 48) return null;
  if (/[\u0000-\u001f\u007f]/.test(cleaned)) return null;
  return cleaned;
}

function loadSession(repo, req) {
  const id = readCookies(req).booth_session;
  if (!id) return null;
  return repo.session(id);
}

function assertCsrf(req, res, session) {
  const sent = String(req.body.csrf ?? '');
  if (!sameToken(sent, session.csrf)) {
    sendHtml(res, 403, render.plainPage({
      title: 'Forbidden',
      message: 'The booth refused that form. Reload and try again.',
    }));
    return false;
  }
  return true;
}

function readCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function setCookie(res, name, value, { path: cookiePath, maxAge }) {
  res.cookie(name, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: cookiePath,
    ...(maxAge ? { maxAge } : {}),
  });
}

function publicOrigin(req) {
  const configured = String(process.env.PUBLIC_HOST || '').trim().replace(/\/+$/, '');
  if (configured) {
    if (/^https?:\/\//i.test(configured)) return configured;
    return `https://${configured}`;
  }
  const trust = req.app?.get?.('trust proxy fn');
  const remote = req.socket?.remoteAddress || req.connection?.remoteAddress;
  const trusted = typeof trust === 'function' && trust(remote, 0);
  const forwarded = trusted ? publicHost(req.get('x-forwarded-host')) : '';
  const host = forwarded || publicHost(req.get('host'));
  if (!host) return '';
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${stripDefaultPort(proto, host)}`;
}

function publicHost(value) {
  const host = String(value || '').split(',')[0].trim();
  if (!host || host.length > 253) return '';
  if (/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host)) return host;
  if (/^\[[0-9A-Fa-f:.]+\](?::\d{1,5})?$/.test(host)) return host;
  return '';
}

function stripDefaultPort(proto, host) {
  if (host.startsWith('[')) return host;
  if (proto === 'https' && host.endsWith(':443')) return host.slice(0, -4);
  if (proto === 'http' && host.endsWith(':80')) return host.slice(0, -3);
  return host;
}

function sendHtml(res, status, html) {
  res.set('Cache-Control', 'no-store');
  res.status(status).type('html').send(html);
}

function rateLimited(attempts, ip) {
  return failures(attempts, ip).length >= 8;
}

function noteFailure(attempts, ip) {
  const recent = failures(attempts, ip);
  recent.push(Date.now());
  attempts.set(ip, recent);
}

function clearFailures(attempts, ip) {
  attempts.delete(ip);
}

function failures(attempts, ip) {
  const now = Date.now();
  return (attempts.get(ip) || []).filter((stamp) => now - stamp < 10 * 60 * 1000);
}

export function start() {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.IP || process.env.HOST || '0.0.0.0';
  const dataDir = process.env.DATA_DIR || path.join(ROOT, 'data');
  const app = createApp({ dataDir });
  app.listen(port, host, () => {
    console.log(`Message Spam booth listening on http://localhost:${port}`);
  });
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (invoked) start();
