// Run with `npm run test:e2e-hook`
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DISCOVERY_HOST, PROTECTED_DIR, evaluateToolCall, loadAllowedHosts } from './agent-env-guard.mjs';

const SCRIPT = fileURLToPath(new URL('./agent-env-guard.mjs', import.meta.url));
const SANDBOX = 'https://sandbox.crm.dynamics.com';
const SECOND = 'https://second.crm.dynamics.com';

const homes = [];
function homeWith(config) {
  const home = mkdtempSync(join(tmpdir(), 'pe-e2e-hook-'));
  homes.push(home);
  if (config !== undefined) {
    mkdirSync(join(home, PROTECTED_DIR));
    writeFileSync(join(home, PROTECTED_DIR, 'config.json'), config);
  }
  return home;
}
after(() => homes.forEach(home => rmSync(home, { recursive: true, force: true })));

const sandboxHome = homeWith(JSON.stringify({ environmentUrl: SANDBOX }));
const allowed = loadAllowedHosts(sandboxHome);

const run = (tool_name, tool_input, hosts = allowed) => evaluateToolCall({ tool_name, tool_input }, hosts);
const shell = (command, tool = 'Bash', hosts = allowed) => run(tool, { command }, hosts);

describe('allowed hosts', () => {
  it('are the sandbox, its API address and discovery', () => {
    assert.deepEqual([...allowed].sort(), [DISCOVERY_HOST, 'sandbox.api.crm.dynamics.com', 'sandbox.crm.dynamics.com']);
  });

  it('include the second environment and its API address when the config has one', () => {
    const home = homeWith(JSON.stringify({ environmentUrl: SANDBOX, secondEnvironmentUrl: SECOND }));
    assert.deepEqual([...loadAllowedHosts(home)].sort(), [
      DISCOVERY_HOST, 'second.api.crm.dynamics.com', 'second.crm.dynamics.com', 'sandbox.api.crm.dynamics.com', 'sandbox.crm.dynamics.com'
    ].sort());
  });

  it('do not include a second environment that is not a valid https address', () => {
    assert.deepEqual([...loadAllowedHosts(homeWith(JSON.stringify({ environmentUrl: SANDBOX, secondEnvironmentUrl: 'http://second.crm.dynamics.com' }))).values()].sort(),
      [...allowed].sort());
  });

  it('do not include a second environment when the sandbox is missing', () => {
    assert.deepEqual([...loadAllowedHosts(homeWith(JSON.stringify({ secondEnvironmentUrl: SECOND })))], [DISCOVERY_HOST]);
  });

  it('are only discovery without a config', () => {
    assert.deepEqual([...loadAllowedHosts(homeWith())], [DISCOVERY_HOST]);
  });

  it('are only discovery with a broken config', () => {
    assert.deepEqual([...loadAllowedHosts(homeWith('{ not json'))], [DISCOVERY_HOST]);
    assert.deepEqual([...loadAllowedHosts(homeWith('{"environmentUrl":"http://sandbox.crm.dynamics.com"}'))], [DISCOVERY_HOST]);
  });
});

describe('Dataverse hosts in shell commands', () => {
  it('lets commands without a Dataverse host through', () => {
    assert.equal(shell('npm run build'), null);
    assert.equal(shell('git log --oneline -5'), null);
    assert.equal(shell('curl https://login.microsoftonline.com/common'), null);
    assert.equal(shell('echo notdynamics.com'), null);
  });

  it('lets the sandbox and discovery through', () => {
    assert.equal(shell(`curl ${SANDBOX}/api/data/v9.2/WhoAmI`), null);
    assert.equal(shell('curl https://sandbox.api.crm.dynamics.com/api/data/v9.2/accounts'), null);
    assert.equal(shell(`curl https://${DISCOVERY_HOST}/api/discovery/v2.0/Instances`, 'PowerShell'), null);
    assert.equal(shell('curl https://SANDBOX.crm.dynamics.com/'), null);
  });

  it('blocks another environment in Bash and PowerShell', () => {
    assert.match(shell('curl https://other.crm.dynamics.com/api/data/v9.2/WhoAmI'), /other\.crm\.dynamics\.com/);
    assert.match(shell('Invoke-RestMethod -Uri "https://other.api.crm4.dynamics.com/api/data/v9.2/accounts"', 'PowerShell'), /other\.api\.crm4\.dynamics\.com/);
  });

  it('blocks a command that names the sandbox and another host', () => {
    assert.ok(shell(`curl ${SANDBOX}/a https://other.crm.dynamics.com/b`));
  });

  it('blocks spellings of a host', () => {
    assert.ok(shell('curl https://OTHER.crm.dynamics.com/'));
    assert.ok(shell('curl https://other.crm.dynamics.com./'));
    assert.ok(shell('curl https://other%2Ecrm.dynamics.com/'));
    assert.ok(shell('curl https://sandbox.crm.dynamics.com@other.crm.dynamics.com/'));
    assert.ok(shell('curl "https://other.crm.dynamics.com:443/"'));
  });

  it('blocks a host that is only a suffix of the allowed one', () => {
    assert.ok(shell('curl https://xsandbox.crm.dynamics.com/'));
    assert.ok(shell('curl https://sandbox.crm4.dynamics.com/'));
  });

  it('blocks the sandbox host when there is no config', () => {
    assert.ok(shell(`curl ${SANDBOX}/`, 'Bash', loadAllowedHosts(homeWith())));
  });

  it('lets both environments of the config through, and nothing else', () => {
    const both = loadAllowedHosts(homeWith(JSON.stringify({ environmentUrl: SANDBOX, secondEnvironmentUrl: SECOND })));
    assert.equal(shell('curl https://second.api.crm.dynamics.com/api/data/v9.2/WhoAmI', 'Bash', both), null);
    assert.equal(shell('curl https://sandbox.crm.dynamics.com/', 'Bash', both), null);
    assert.ok(shell('curl https://third.crm.dynamics.com/', 'Bash', both));
    assert.ok(shell('curl https://second.crm.dynamics.com/', 'Bash', allowed));
  });

  it('says what to do', () => {
    assert.match(shell('curl https://other.crm.dynamics.com/'), /Only the environments from the e2e config and the discovery service/);
  });
});

describe('the e2e folder and file tools', () => {
  const home = `C:\\Users\\someone\\${PROTECTED_DIR}`;

  it('blocks writing into the folder, with either slash and with path tricks', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit']) {
      assert.ok(run(tool, { file_path: `${home}\\config.json` }), tool);
    }
    assert.ok(run('Write', { file_path: `/home/someone/${PROTECTED_DIR}/profile/x` }));
    assert.ok(run('Write', { file_path: `C:/Users/someone/x/../${PROTECTED_DIR}/config.json` }));
    assert.ok(run('Write', { file_path: `C:/Users/someone/${PROTECTED_DIR.toUpperCase()}/config.json` }));
    assert.ok(run('Write', { file_path: `C:/Users/someone/${PROTECTED_DIR}./config.json` }));
    assert.ok(run('NotebookEdit', { notebook_path: `${home}\\n.ipynb` }));
  });

  it('lets other files through, the hook itself included', () => {
    assert.equal(run('Edit', { file_path: 'C:/work/app/scripts/e2e/agent-env-guard.mjs' }), null);
    assert.equal(run('Write', { file_path: 'C:/work/app/e2e/README.md' }), null);
    assert.equal(run('Edit', { file_path: 'C:/work/power-explorer-e2e-notes.md' }), null);
  });

  it('does not look into the text a file tool writes', () => {
    assert.equal(run('Write', { file_path: 'C:/work/a.spec.ts', content: "fetch('https://other.crm.dynamics.com/')" }), null);
  });
});

describe('the e2e folder and shell commands', () => {
  const dir = `$env:USERPROFILE\\${PROTECTED_DIR}`;

  it('blocks writes, in Bash and PowerShell', () => {
    for (const command of [
      `echo '{}' > ~/${PROTECTED_DIR}/config.json`,
      `echo x >> ~/${PROTECTED_DIR}/config.json`,
      `rm -rf ~/${PROTECTED_DIR}/profile`,
      `sed -i 's/a/b/' ~/${PROTECTED_DIR}/config.json`,
      `cp other.json ~/${PROTECTED_DIR}/config.json`,
      `cat x | tee ~/${PROTECTED_DIR}/config.json`,
      `node -e "require('fs').writeFileSync(process.env.HOME + '/${PROTECTED_DIR}/config.json', '{}')"`,
      `cd ~/${PROTECTED_DIR}`,
      `cat ~/${PROTECTED_DIR}/config.json; rm -rf build`,
      `cat $(rm ~/${PROTECTED_DIR}/config.json)`
    ]) {
      assert.ok(shell(command), command);
    }
    for (const command of [
      `Set-Content ${dir}\\config.json '{}'`,
      `Remove-Item -Recurse ${dir}\\profile`,
      `'{}' | Out-File ${dir}\\config.json`,
      `New-Item ${dir}\\config.json -Force`,
      `Set-Location ${dir}`,
      `(Get-Content ${dir}\\config.json) -replace 'a','b' | Set-Content ${dir}\\config.json`
    ]) {
      assert.ok(shell(command, 'PowerShell'), command);
    }
  });

  it('lets reads through', () => {
    for (const command of [
      `cat ~/${PROTECTED_DIR}/config.json`,
      `ls -la ~/${PROTECTED_DIR}`,
      `grep -r environmentUrl ~/${PROTECTED_DIR} 2>/dev/null`,
      `cat ~/${PROTECTED_DIR}/config.json 2>&1 | head -5`,
      `head -n 3 "C:\\Users\\someone\\${PROTECTED_DIR}\\config.json"`
    ]) {
      assert.equal(shell(command), null, command);
    }
    for (const command of [
      `Get-Content ${dir}\\config.json`,
      `Get-ChildItem ${dir} -Recurse`,
      `Test-Path ${dir}\\profile\\msal-cache.bin`,
      `Get-Content ${dir}\\config.json 2>$null`
    ]) {
      assert.equal(shell(command, 'PowerShell'), null, command);
    }
  });

  it('does not care about commands that never mention the folder', () => {
    assert.equal(shell('rm -rf dist'), null);
    assert.equal(shell('echo hi > out.txt'), null);
  });
});

describe('other tools', () => {
  it('are not looked at', () => {
    assert.equal(run('Read', { file_path: `C:/Users/someone/${PROTECTED_DIR}/config.json` }), null);
    assert.equal(run('Grep', { pattern: 'other.crm.dynamics.com' }), null);
    assert.equal(evaluateToolCall({}), null);
  });
});

describe('the command line', () => {
  const call = (stdin, home) => spawnSync(process.execPath, [SCRIPT], {
    input: stdin,
    encoding: 'utf-8',
    env: { ...process.env, USERPROFILE: home, HOME: home }
  });
  const input = (tool_name, tool_input) => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input });

  it('exits with 0 and no output for an allowed call', () => {
    const result = call(input('Bash', { command: `curl ${SANDBOX}/` }), sandboxHome);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
  });

  it('exits with 2 and a message on stderr for a foreign host', () => {
    const result = call(input('PowerShell', { command: 'curl https://other.crm.dynamics.com/' }), sandboxHome);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Blocked by agent-env-guard: .*other\.crm\.dynamics\.com/);
  });

  it('reads the sandbox from the config of the user running it', () => {
    const result = call(input('Bash', { command: `curl ${SANDBOX}/` }), homeWith());
    assert.equal(result.status, 2);
  });

  it('exits with 2 for a write into the e2e folder', () => {
    const result = call(input('Write', { file_path: join(sandboxHome, PROTECTED_DIR, 'config.json') }), sandboxHome);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Only the owner changes them/);
  });

  it('exits with 2 for input that is not JSON', () => {
    const result = call('not json', sandboxHome);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /not valid JSON/);
  });
});
