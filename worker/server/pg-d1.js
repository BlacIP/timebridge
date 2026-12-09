// The subset of Cloudflare D1's API the worker uses, on Postgres (node-postgres).
// SQL in src/ is written to run unchanged on SQLite and Postgres; this only
// turns `?` placeholders into $1, $2, … and BIGINTs back into numbers.
import pg from 'pg';

pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // BIGINT / COUNT(*): ms timestamps fit safely

function toPg(sql) {
  let n = 0, out = '', quoted = false;
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${++n}` : ch;
  }
  return out;
}

const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);

class Statement {
  constructor(pool, sql, params = []) {
    this.pool = pool;
    this.sql = sql;
    this.text = toPg(sql);
    this.params = params;
  }
  bind(...params) { return new Statement(this.pool, this.sql, params.map(clean)); }
  async _query(client) { return (client || this.pool).query(this.text, this.params); }
  static shape(r) { return { results: r.rows, success: true, meta: { changes: r.rowCount ?? 0 } }; }
  async all() { return Statement.shape(await this._query()); }
  async first() { return (await this._query()).rows[0] ?? null; }
  async run() { return Statement.shape(await this._query()); }
}

export class PgD1 {
  constructor(connectionString, { ssl, max = 5 } = {}) {
    this.pool = new pg.Pool({ connectionString, max, ssl });
    this.pool.on('error', (err) => console.error('postgres pool error', err.message));
  }
  async exec(sql) { await this.pool.query(sql); }
  prepare(sql) { return new Statement(this.pool, sql); }
  // D1 runs a batch as one transaction.
  async batch(statements) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const out = [];
      for (const s of statements) out.push(Statement.shape(await s._query(client)));
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
