// Runs the Supabase CLI with credentials from .env, so every `npm run db:*` command uses the
// project named by SUPABASE_URL. Usage: node scripts/supabase.mjs <cli args…>
//   node scripts/supabase.mjs types   — regenerate src/lib/server/database.types.ts
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnv, root } from './lib/env.mjs';

const env = loadEnv();

export function supabase(args, { capture = false } = {}) {
  const result = spawnSync('npx', ['supabase', ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
  });
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  if (args[0] === 'types') {
    // Write the file only on success, so a failed run never leaves it empty.
    const result = supabase(['gen', 'types', 'typescript', '--linked', '--schema', 'public'], { capture: true });
    if (result.status !== 0 || !result.stdout.trim()) process.exit(result.status || 1);
    const out = join(root, 'src/lib/server/database.types.ts');
    writeFileSync(out, result.stdout);
    console.log('Wrote src/lib/server/database.types.ts');
  } else {
    const withPassword = env.SUPABASE_DB_PASSWORD && ['push', 'pull', 'link'].some((cmd) => args.includes(cmd)) && !args.includes('-p');
    process.exit(supabase(withPassword ? [...args, '-p', env.SUPABASE_DB_PASSWORD] : args).status ?? 1);
  }
}
