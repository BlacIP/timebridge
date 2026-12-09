// The subset of Cloudflare D1's API the worker uses, on Node's built-in
// SQLite (node:sqlite, Node 22.13+). Lets the same code run on a plain VM.
import { DatabaseSync } from 'node:sqlite';

const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) { return new Statement(this.db, this.sql, params.map(clean)); }
  _isRead() { return /^\s*(SELECT|WITH)\b/i.test(this.sql); }
  _all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  _run() {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
  async all() { return this._all(); }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async run() { return this._run(); }
}

export class SqliteD1 {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) { return new Statement(this.db, sql); }
  // D1 runs a batch as one transaction.
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => (s._isRead() ? s._all() : s._run()));
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}
