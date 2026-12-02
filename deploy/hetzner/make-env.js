#!/usr/bin/env node
// Turns the Fly machine's environment (the output of `node -p
// JSON.stringify(process.env)` run there) into the files the Hetzner server
// reads:
//   <out>/.env        every key the app needs, one KEY=value per line
//   <out>/caddy.env   SITE_DOMAINS for Caddy
// Prints key names only, never values.
const fs = require('fs');
const path = require('path');

const [, , src, outDir] = process.argv;
if (!src || !outDir) {
  console.error('usage: make-env.js <fly-env-output> <out-dir>');
  process.exit(2);
}

// flyctl may print other lines around the JSON; take the line that is it.
const line = fs.readFileSync(src, 'utf8').split('\n').find((l) => l.trim().startsWith('{'));
if (!line) {
  console.error('No environment found in the Fly output.');
  process.exit(1);
}
const env = JSON.parse(line);

// The machine's own variables, and ones docker-compose.yml sets itself.
const DROP = new Set(['PATH', 'HOME', 'HOSTNAME', 'TERM', 'PWD', 'OLDPWD', 'SHLVL', 'USER', 'LOGNAME',
  'SHELL', 'MAIL', '_', 'NODE_VERSION', 'YARN_VERSION', 'LANG', 'LANGUAGE', 'LS_COLORS', 'PRIMARY_REGION',
  'NODE_ENV', 'PORT', 'DATA_DIR', 'NODE_OPTIONS']);
const keys = Object.keys(env).filter((k) => !DROP.has(k) && !/^(FLY_|SSH_|LC_)/.test(k)).sort();

if (!env.DATABASE_URL) {
  console.error('DATABASE_URL is not set on Fly. The move relies on the database copy of the store; stopping.');
  process.exit(1);
}

// talklive.pk joins the other spare domains: it redirects to the main one.
const aliases = new Set(String(env.ALIAS_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
aliases.add('talklive.pk');
env.ALIAS_HOSTS = [...aliases].join(',');

const bad = keys.filter((k) => /[\r\n]/.test(String(env[k])));
if (bad.length) {
  console.error('These values span several lines and cannot go in an env file:', bad.join(', '));
  process.exit(1);
}

fs.writeFileSync(path.join(outDir, '.env'), keys.map((k) => `${k}=${env[k]}`).join('\n') + '\n', { mode: 0o600 });

const canonical = String(env.CANONICAL_HOST || 'talklive.app').trim().toLowerCase();
const domains = new Set([canonical, `www.${canonical}`]);
for (const a of aliases) { domains.add(a); domains.add(`www.${a}`); }
for (const k of ['ADMIN_HOST', 'LANDING_HOST']) {
  const h = String(env[k] || '').trim().toLowerCase();
  if (h) domains.add(h);
}
fs.writeFileSync(path.join(outDir, 'caddy.env'), `SITE_DOMAINS=${[...domains].join(', ')}\n`);

console.log(`Copied ${keys.length} settings: ${keys.join(', ')}`);
console.log(`Domains: ${[...domains].join(', ')}`);
