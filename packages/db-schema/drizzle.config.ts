import { defineConfig } from 'drizzle-kit'
export default defineConfig({
  dialect: 'postgresql',
  out: './src/generated',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot' },
  tablesFilter: ['!schema_migrations'],
  introspect: { casing: 'camel' },
})
