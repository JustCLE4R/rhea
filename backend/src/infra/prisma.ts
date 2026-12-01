import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma 7 client for aaPanel MySQL 8 (`tools_db` via `host.docker.internal`), using the
 * MariaDB driver adapter. Never point DATABASE_URL at the host's `minecraft` database.
 */
export function createPrismaClient(databaseUrl: string, connectionLimit: number): PrismaClient {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'mysql:' && url.protocol !== 'mariadb:') throw new Error('DATABASE_URL must be a mysql:// URL.');
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ''),
    connectionLimit,
    // MySQL 8's default `caching_sha2_password` needs the server RSA key on non-TLS connections.
    // Acceptable here: traffic stays on the private Docker bridge / host gateway, never the internet.
    allowPublicKeyRetrieval: true,
  });
  return new PrismaClient({ adapter });
}

export type { PrismaClient };
