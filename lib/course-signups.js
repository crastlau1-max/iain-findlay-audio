'use strict';
// Course enrollments & waitlist signups stored in data/course-signups.json.
const path = require('path');
const crypto = require('crypto');
const { readJson, writeJson } = require('./store');

const FILE = path.join(__dirname, '..', 'data', 'course-signups.json');
const STATUSES = ['new', 'contacted', 'enrolled', 'archived'];
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const clean = (v, n = 200) => String(v || '').trim().slice(0, n);

const load = () => readJson(FILE, { signups: [] });
const save = db => writeJson(FILE, db);

function list() {
  return [...(load().signups || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function add(input = {}) {
  const name = clean(input.name, 120);
  const email = clean(input.email, 160).toLowerCase();
  if (!name) { const e = new Error('Please enter your name.'); e.status = 400; throw e; }
  if (!validEmail(email)) { const e = new Error('Please enter a valid email address.'); e.status = 400; throw e; }
  const db = load();
  db.signups ||= [];
  const item = {
    id: crypto.randomBytes(6).toString('hex'),
    name,
    email,
    phone: clean(input.phone, 40),
    sessionStart: /^\d{4}-\d{2}-\d{2}$/.test(input.sessionStart || '') ? input.sessionStart : '',
    experience: clean(input.experience, 80),
    note: clean(input.note, 800),
    status: 'new',
    createdAt: new Date().toISOString()
  };
  db.signups.unshift(item);
  save(db);
  return item;
}

function setStatus(id, status) {
  if (!STATUSES.includes(status)) { const e = new Error('Invalid status'); e.status = 400; throw e; }
  const db = load();
  const item = (db.signups || []).find(s => s.id === id);
  if (!item) { const e = new Error('Signup not found'); e.status = 404; throw e; }
  item.status = status;
  item.updatedAt = new Date().toISOString();
  save(db);
  return item;
}

function remove(id) {
  const db = load();
  const before = (db.signups || []).length;
  db.signups = (db.signups || []).filter(s => s.id !== id);
  if (db.signups.length === before) { const e = new Error('Signup not found'); e.status = 404; throw e; }
  save(db);
  return { ok: true };
}

module.exports = { list, add, setStatus, remove, STATUSES };
