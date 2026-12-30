// The settings come from outside (environment variables), never from the repository. See .env.example.
const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`The setting ${name} is missing (see .env.example)`);
  return value;
};

export const config = {
  port: Number(process.env.PORT ?? 8787),
  database: need("DATABASE_URL"),
  /** Signs the logins. Changing it logs everybody out. */
  secret: need("LOGIN_SECRET"),
  /** The private folder for photos and farm files. */
  files: need("FILES_DIR"),
  /** The nightly backups; the newest few are kept here until somebody fetches them. */
  backups: process.env.BACKUPS_DIR ?? `${need("FILES_DIR")}-backups`,
  /** Who shows this key may fetch the newest backup. It is encrypted: reading it needs BACKUP_PASSWORD. */
  backupKey: process.env.BACKUP_KEY || null,
  /** An app older than this may look, but must update before it sends anything. */
  lowestVersion: process.env.LOWEST_VERSION ?? "2.0.0",
  /** Only this computer uses it without HTTPS. */
  https: process.env.HTTPS !== "off",
  /** Satellite pictures, push messages and daily checks run beside the backend, unless this is "off". */
  worker: process.env.WORKER !== "off",
};
if (config.backupKey && config.backupKey.length < 32) throw new Error("BACKUP_KEY must have at least 32 characters");
if (config.secret.length < 32) throw new Error("LOGIN_SECRET must have at least 32 characters");
