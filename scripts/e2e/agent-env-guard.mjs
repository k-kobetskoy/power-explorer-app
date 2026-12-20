#!/usr/bin/env node
// Claude Code PreToolUse hook for the e2e sandbox. Plain Node, no dependencies.
// It reads the tool call as JSON from stdin and blocks it (exit code 2, reason on stderr) when it
//   - names a *.dynamics.com host that is not one of the two environments of the e2e config or the discovery service, or
//   - writes into the .power-explorer-e2e folder (Edit, Write, MultiEdit, NotebookEdit, or a shell command).
// Reading is never blocked. This is the third layer after the guard in the app and the Playwright fixtures.
// It looks at text, so a command that builds a host name at run time passes: the main-process guard is the real barrier.
// Setup: e2e/README.md

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROTECTED_DIR = '.power-explorer-e2e';
export const DISCOVERY_HOST = 'globaldisco.crm.dynamics.com';

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// A shell segment that starts with one of these cannot change a file by itself. `cd` and its kin are
// left out on purpose: the shell keeps its folder between calls, so a later `echo x > config.json` would not mention the folder
const READ_ONLY_COMMANDS = new Set([
  'cat', 'type', 'ls', 'dir', 'gc', 'get-content', 'get-childitem', 'gci', 'get-item', 'gi', 'test-path',
  'head', 'tail', 'less', 'more', 'grep', 'egrep', 'fgrep', 'rg', 'select-string', 'sls', 'findstr', 'wc',
  'stat', 'tree', 'echo', 'write-output', 'write-host', 'printf', 'pwd', 'resolve-path', 'get-location'
]);

const DYNAMICS_HOST = /(?:[a-z0-9-]+\.)+dynamics\.com\b/gi;

/** The web and API host of an environment: `org.crm.dynamics.com` and `org.api.crm.dynamics.com`. */
function hostsOfEnvironment(environmentUrl) {
  let host;
  try {
    const url = new URL(environmentUrl);
    if (url.protocol !== 'https:') return [];
    host = url.hostname.toLowerCase();
  } catch {
    return [];
  }
  const labels = host.split('.');
  const counterpart = labels[1] === 'api' ? [labels[0], ...labels.slice(2)] : [labels[0], 'api', ...labels.slice(1)];
  return [host, counterpart.join('.')];
}

/** The hosts a command may name: discovery, and the sandbox and the second environment when the config is readable. */
export function loadAllowedHosts(home = homedir()) {
  const hosts = new Set([DISCOVERY_HOST]);
  try {
    const config = JSON.parse(readFileSync(join(home, PROTECTED_DIR, 'config.json'), 'utf-8'));
    hostsOfEnvironment(config?.environmentUrl).forEach(host => hosts.add(host));
    // Without a valid sandbox the app refuses to start, so the second address alone must not open anything
    if (hosts.size > 1) {
      hostsOfEnvironment(config?.secondEnvironmentUrl).forEach(host => hosts.add(host));
    }
  } catch {
    // Without a usable config only discovery is allowed
  }
  return hosts;
}

function dynamicsHostsIn(text) {
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // keep the text as it is
  }
  const found = new Set();
  for (const candidate of [text, decoded]) {
    for (const match of candidate.matchAll(DYNAMICS_HOST)) {
      found.add(match[0].toLowerCase());
    }
  }
  return [...found];
}

function checkHosts(command, allowedHosts) {
  const foreign = dynamicsHostsIn(command).filter(host => !allowedHosts.has(host));
  if (foreign.length === 0) return null;
  return `The command names the Dataverse host ${foreign.map(host => `"${host}"`).join(', ')}, which is not an e2e environment. ` +
    'Only the environments from the e2e config and the discovery service may be used. Do not name any other *.dynamics.com host.';
}

function mentionsProtectedDir(text) {
  return text.toLowerCase().includes('power-explorer-e2e');
}

function isReadOnlySegment(segment) {
  let tokens = segment.trim().replace(/^[({&\s]+/, '').split(/\s+/);
  // Leading VAR=value assignments do not change what runs
  while (tokens.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0])) tokens = tokens.slice(1);
  if (tokens.length === 0 || tokens[0] === '') return true;

  const name = tokens[0].replace(/^["']|["']$/g, '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
  return READ_ONLY_COMMANDS.has(name);
}

function checkShellWrites(command) {
  if (!mentionsProtectedDir(command)) return null;

  // Redirections to nowhere and to the other output stream do not write a file
  const plain = command.replace(/\d?>\s*(?:\/dev\/null|\$null|nul)\b/gi, '').replace(/\d?>&\d/g, '');
  const readOnly = !/>|<\(|\$\(|`/.test(plain)
    && plain.split(/\||;|&&|&|\r?\n/).every(isReadOnlySegment);

  return readOnly ? null :
    `The command mentions the ${PROTECTED_DIR} folder and is not a plain read. The e2e config and the test profile may be ` +
    'read, but only the owner changes them. Ask the owner if the config has to change.';
}

function checkFilePath(filePath) {
  const segments = posix.normalize(String(filePath).replace(/\\/g, '/')).split('/');
  // Windows ignores trailing dots and spaces in a name
  const inside = segments.some(segment => segment.replace(/[. ]+$/, '').toLowerCase() === PROTECTED_DIR);

  return inside ?
    `The path is inside the ${PROTECTED_DIR} folder, which holds the e2e config and the test profile. Only the owner changes them. ` +
    'Ask the owner if the config has to change.' : null;
}

/** The reason to block the tool call, or null to let it through. */
export function evaluateToolCall(input, allowedHosts = loadAllowedHosts()) {
  const toolName = input?.tool_name;
  const toolInput = input?.tool_input ?? {};

  if (SHELL_TOOLS.has(toolName)) {
    const command = String(toolInput.command ?? '');
    return checkHosts(command, allowedHosts) ?? checkShellWrites(command);
  }
  if (FILE_TOOLS.has(toolName)) {
    return checkFilePath(toolInput.file_path ?? toolInput.notebook_path ?? '');
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf-8'));
  } catch {
    process.stderr.write('agent-env-guard: the hook input is not valid JSON, so the call is blocked.\n');
    process.exit(2);
  }

  const reason = evaluateToolCall(input);
  if (reason) {
    process.stderr.write(`Blocked by agent-env-guard: ${reason}\n`);
    process.exit(2);
  }
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main();
}
