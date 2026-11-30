import { defineConfig } from 'prisma/config';

// Prisma 7 CLI config. DATABASE_URL is only required by commands that connect (migrate deploy/dev);
// `prisma generate` and `prisma migrate diff --from-empty` work without it (CI, Docker builder).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'mysql://unset:unset@127.0.0.1:3306/unset' },
});
