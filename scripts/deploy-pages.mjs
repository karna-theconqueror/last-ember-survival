import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const git = process.platform === 'win32' ? 'git.exe' : 'git';

// Build with the GitHub Pages subpath base.
execFileSync(npm, ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, GITHUB_PAGES: 'true' },
});

const remote = execFileSync(git, ['remote', 'get-url', 'origin'], {
  cwd: root,
  encoding: 'utf8',
}).trim();

const dir = mkdtempSync(path.join(tmpdir(), 'last-ember-pages-'));
try {
  cpSync(path.join(root, 'dist'), dir, { recursive: true });
  const runGit = (args) => execFileSync(git, args, { cwd: dir, stdio: 'inherit' });
  runGit(['init', '-b', 'gh-pages']);
  runGit(['remote', 'add', 'origin', remote]);
  runGit(['add', '-A']);
  runGit(['-c', 'user.name=deploy-bot', '-c', 'user.email=deploy-bot@users.noreply.github.com',
    'commit', '-m', 'Deploy Last Ember to GitHub Pages']);
  runGit(['push', '--force', 'origin', 'gh-pages']);
  console.log('Deployed dist/ to origin gh-pages');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
