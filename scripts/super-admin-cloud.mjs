// Crée le super administrateur sur la base hébergée (réglages lus dans .env.cloud).
// Usage : node scripts/super-admin-cloud.mjs
import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL('../.env.cloud', import.meta.url)));

// Sortie que l’on peut rendre muette pendant la saisie du mot de passe.
let muted = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
const email = await rl.question('Adresse e-mail du super administrateur : ');
process.stdout.write('Mot de passe (12 caractères minimum, rien ne s’affiche) : ');
muted = true;
const password = await rl.question('');
rl.close();
process.stdout.write('\n');

const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/db/create-super-admin.ts'], {
  cwd: fileURLToPath(new URL('../server/', import.meta.url)),
  env: { ...process.env, SUPER_ADMIN_EMAIL: email.trim(), SUPER_ADMIN_PASSWORD: password },
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
