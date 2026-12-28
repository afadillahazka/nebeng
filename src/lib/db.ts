import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { loadEnv } from "vite";

const env = {
  ...loadEnv(
    process.env.NODE_ENV || "development",
    process.cwd(),
    ""
  ),
  ...process.env,
};

const {
  SIVIA_DB_HOST,
  SIVIA_DB_PORT,
  SIVIA_DB_NAME,
  SIVIA_DB_USER,
  SIVIA_DB_PASSWORD,
  SIVIA_DB_CA,
} = env;

// Validasi environment variables
const required = {
  SIVIA_DB_HOST,
  SIVIA_DB_PORT,
  SIVIA_DB_NAME,
  SIVIA_DB_USER,
  SIVIA_DB_PASSWORD,
};

for (const [key, value] of Object.entries(required)) {
  if (!value) {
    throw new Error(
      `Environment variable ${key} belum terbaca!`
    );
  }
}

// PostgreSQL connection pool
const pool = new Pool({
  host: SIVIA_DB_HOST,
  port: Number(SIVIA_DB_PORT),
  database: SIVIA_DB_NAME,
  user: SIVIA_DB_USER,
  password: SIVIA_DB_PASSWORD,

  ssl: SIVIA_DB_CA
    ? {
        ca: readFileSync(SIVIA_DB_CA, "utf8"),
        rejectUnauthorized: true,
      }
    : {
        rejectUnauthorized: true,
      },

  connectionTimeoutMillis: 5000,
  max: 5,
});

console.log("PostgreSQL configuration:", {
  host: SIVIA_DB_HOST,
  port: SIVIA_DB_PORT,
  database: SIVIA_DB_NAME,
});

export default pool;