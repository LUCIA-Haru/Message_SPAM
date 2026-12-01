import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, randomToken } from './auth.js';

export const DEFAULT_ADMIN_USERNAME = 'admin';
export const DEFAULT_ADMIN_PASSWORD = 'lumen-stage-left';

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export function openDatabase(dataDir, { adminPassword } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'booth.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      csrf TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      mission_type TEXT NOT NULL,
      mission_config TEXT NOT NULL,
      bypass_code TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS passes (
      token TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      via TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  seed(db, adminPassword);
  return createRepository(db);
}

function seed(db, adminPassword) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;
  const password = adminPassword || process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  db.prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)').run(
    DEFAULT_ADMIN_USERNAME,
    hashPassword(password),
    Date.now(),
  );
}

function createRepository(db) {
  const userByUsername = db.prepare('SELECT * FROM users WHERE username = ?');
  const userById = db.prepare('SELECT * FROM users WHERE id = ?');
  const updatePassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
  const insertSession = db.prepare(
    'INSERT INTO sessions (id, user_id, csrf, created_at) VALUES (?, ?, ?, ?)',
  );
  const sessionById = db.prepare('SELECT * FROM sessions WHERE id = ?');
  const deleteSessionById = db.prepare('DELETE FROM sessions WHERE id = ?');
  const listCampaigns = db.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC, id DESC');
  const campaignById = db.prepare('SELECT * FROM campaigns WHERE id = ?');
  const campaignBySlug = db.prepare('SELECT * FROM campaigns WHERE slug = ?');
  const insertCampaign = db.prepare(`
    INSERT INTO campaigns (
      title, body, slug, mission_type, mission_config, bypass_code, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateCampaignStmt = db.prepare(`
    UPDATE campaigns
    SET title = ?, body = ?, slug = ?, mission_type = ?, mission_config = ?, bypass_code = ?, updated_at = ?
    WHERE id = ?
  `);
  const deleteCampaignStmt = db.prepare('DELETE FROM campaigns WHERE id = ?');
  const deletePasses = db.prepare('DELETE FROM passes WHERE slug = ?');
  const insertPass = db.prepare(
    'INSERT INTO passes (token, slug, via, created_at) VALUES (?, ?, ?, ?)',
  );
  const passByToken = db.prepare('SELECT * FROM passes WHERE token = ? AND slug = ?');

  return {
    db,
    close() {
      db.close();
    },
    userByUsername(username) {
      return userByUsername.get(username);
    },
    userById(id) {
      return userById.get(id);
    },
    updatePassword(userId, passwordHash) {
      updatePassword.run(passwordHash, userId);
    },
    createSession(userId) {
      const id = randomToken(32);
      const csrf = randomToken(24);
      insertSession.run(id, userId, csrf, Date.now());
      return { id, user_id: userId, csrf, created_at: Date.now() };
    },
    session(id) {
      const row = sessionById.get(id);
      if (!row) return null;
      if (Date.now() - row.created_at > SESSION_MS) {
        deleteSessionById.run(id);
        return null;
      }
      return row;
    },
    deleteSession(id) {
      deleteSessionById.run(id);
    },
    campaigns() {
      return listCampaigns.all();
    },
    campaign(id) {
      return campaignById.get(id);
    },
    campaignBySlug(slug) {
      return campaignBySlug.get(slug);
    },
    insertCampaign(value) {
      const now = Date.now();
      const info = insertCampaign.run(
        value.title,
        value.body,
        value.slug,
        value.mission_type,
        JSON.stringify(value.mission_config),
        value.bypass_code,
        now,
        now,
      );
      return Number(info.lastInsertRowid);
    },
    updateCampaign(id, value, previousSlug) {
      if (previousSlug !== value.slug) deletePasses.run(previousSlug);
      updateCampaignStmt.run(
        value.title,
        value.body,
        value.slug,
        value.mission_type,
        JSON.stringify(value.mission_config),
        value.bypass_code,
        Date.now(),
        id,
      );
    },
    deleteCampaign(id) {
      const row = campaignById.get(id);
      if (!row) return false;
      deletePasses.run(row.slug);
      deleteCampaignStmt.run(id);
      return true;
    },
    insertPass(slug, via) {
      const token = randomToken(24);
      insertPass.run(token, slug, via, Date.now());
      return token;
    },
    pass(token, slug) {
      return passByToken.get(token, slug);
    },
  };
}
