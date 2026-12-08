const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { PGlite } = require('@electric-sql/pglite');

let mode = 'pg';
let pool = null;
let pglite = null;
let pgliteQueue = Promise.resolve();

function getDataDir() {
  if (process.env.PG_MEMORY === '1') return undefined; // in-memory for tests
  const dir = path.join(__dirname, '..', 'data', 'pgdata');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function initDb() {
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  if (process.env.DATABASE_URL) {
    mode = 'pg';
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(schemaSql);
  } else {
    mode = 'pglite';
    const dataDir = getDataDir();
    pglite = dataDir ? new PGlite(dataDir) : new PGlite();
    await pglite.waitReady;
    await pglite.exec(schemaSql);
  }
  return mode;
}

async function query(sql, params = []) {
  if (mode === 'pg') {
    return pool.query(sql, params);
  }
  return pglite.query(sql, params);
}

async function q1(clientOrPool, sql, params = []) {
  const res = await clientOrPool.query(sql, params);
  return res.rows[0] || null;
}

function tx(fn) {
  if (mode === 'pg') {
    return (async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })();
  }

  // Serialize PGlite transactions cleanly to avoid overlapping transaction blocks
  const run = pgliteQueue.then(() =>
    pglite.transaction(async (t) => fn(t))
  );
  pgliteQueue = run.catch(() => {});
  return run;
}

function getDbClient() {
  return {
    query: (sql, params) => query(sql, params),
    mode: () => mode,
  };
}

async function closeDb() {
  if (pool) await pool.end();
  if (pglite) await pglite.close();
}

module.exports = {
  initDb,
  query,
  q1,
  tx,
  getDbClient,
  closeDb,
  getMode: () => mode,
};
