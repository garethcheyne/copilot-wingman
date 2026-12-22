/**
 * Loads the repo-root .env for local development. Imported first by server.ts:
 * ES module imports run before the importing module's own code, so calling
 * dotenv inside server.ts would come too late for modules that read
 * process.env when they load (the database pool, Better Auth).
 *
 * Values already in the environment win. In Docker there is no .env at this
 * path and compose passes the variables instead, so this does nothing there.
 */
import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(here, '../../.env'), quiet: true });
