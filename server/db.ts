import postgres from 'postgres';

let sql: ReturnType<typeof postgres> | null = null;

/** Lazy Postgres client via Supabase pooler connection string. */
export function db() {
  if (sql) return sql;
  const url = process.env.SUPABASE_DIRECT_CONNECTION_STRING_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('SUPABASE_DIRECT_CONNECTION_STRING_URL is not set');
  const withSsl = url.includes('sslmode=') ? url : `${url}${url.includes('?') ? '&' : '?'}sslmode=require`;
  sql = postgres(withSsl, {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false, // required for Supabase transaction/session pooler
  });
  return sql;
}

export function dbConfigured(): boolean {
  return Boolean(process.env.SUPABASE_DIRECT_CONNECTION_STRING_URL ?? process.env.DATABASE_URL);
}
