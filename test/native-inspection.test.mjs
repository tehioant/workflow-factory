import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = (path) => readFileSync(new URL(path, root), 'utf8');

function checkPython(body) {
  const runner =
    String.raw`
import importlib.util, os, sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('inspection', sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
def deny_io(event, args):
    if event in ('subprocess.Popen', 'os.system', 'os.posix_spawn', 'socket.__new__', 'socket.connect'):
        raise AssertionError(f'Unmocked process or socket: {event}')
sys.addaudithook(deny_io)
with TemporaryDirectory(prefix='wf-inspection-test-') as tmp:
    scratch = Path(tmp).resolve()
` + body;
  const result = spawnSync(
    'python3',
    ['-IB', '-c', runner, fileURLToPath(new URL('desktop/scripts/inspect-native.py', root))],
    {
      cwd: fileURLToPath(root),
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

test('native inspection hands an empty private profile to the bundled app', () => {
  checkPython(String.raw`
    from hashlib import sha256
    from stat import S_IMODE
    from types import SimpleNamespace
    binary = scratch / 'reviewed-build'; binary.write_bytes(b'\x7fELF\0--wf-native-inspection-v1\0')
    digest = sha256(binary.read_bytes()).hexdigest()
    def inspect_profile(argv, **_):
        profile = Path(argv[argv.index('/profile') - 1])
        assert S_IMODE(profile.stat().st_mode) == 0o700
        assert {p.name for p in profile.iterdir()} == {'home', 'data', 'config', 'cache', 'state', 'runtime'}
        for directory in profile.iterdir():
            assert S_IMODE(directory.stat().st_mode) == 0o700
            assert not list(directory.iterdir()), f'launcher wrote to the new {directory.name} directory'
        control = Path(argv[argv.index('/control') - 1])
        authority = control / 'Xauthority'
        assert S_IMODE(authority.stat().st_mode) == 0o600 and authority.stat().st_size == 0
        return SimpleNamespace(returncode=0)
    with patch.object(m, 'check_host'), patch.object(m.subprocess, 'run', side_effect=inspect_profile) as boundary:
        assert m.main(['--launch', '--binary', str(binary), '--sha256', digest, '--scratch', str(scratch)]) == 0
        boundary.assert_called_once()
`);
});

test('native inspection plan gives the real bundled window only its private OS display and commands', () => {
  checkPython(String.raw`
    launch = m.launch_command(scratch)
    inspect = m.inspection_command(scratch)
    for argv in (launch, inspect):
        assert argv[0] == '/usr/bin/bwrap'
        for flag in ('--unshare-user', '--unshare-ipc', '--unshare-pid', '--unshare-net', '--unshare-uts',
                     '--die-with-parent', '--new-session', '--clearenv'):
            assert flag in argv, flag
        assert '--share-net' not in argv and '--bind-try' not in argv
        assert argv[argv.index('--cap-drop') + 1] == 'ALL'
        assert (str(scratch / 'x11'), '/tmp/.X11-unix') in list(zip(argv, argv[1:]))
        for blocked in ('/home', '/var/run', '/tmp/.X11-unix/X0', '/usr/bin/docker', '/usr/local', '/dev/dri'):
            assert blocked not in argv, blocked
    assert [(launch[i + 1], launch[i + 2]) for i, v in enumerate(launch) if v == '--bind'] == [
        (str(scratch / 'profile'), '/profile'), (str(scratch / 'control'), '/control'),
        (str(scratch / 'x11'), '/tmp/.X11-unix')]
    readonly = [(launch[i + 1], launch[i + 2]) for i, v in enumerate(launch) if v == '--ro-bind']
    assert ('/usr/bin', '/usr/bin') not in readonly  # Executable paths are bound one by one.
    assert (str(scratch / 'workflow-desktop'), '/candidate/workflow-desktop') in readonly
    assert launch[-2:] == ['/candidate/workflow-desktop', '--wf-native-inspection-v1']
    assert any('-nolisten tcp' in arg for arg in launch)
    env = {launch[i + 1]: launch[i + 2] for i, v in enumerate(launch) if v == '--setenv'}
    assert env['XDG_DATA_HOME'] == '/profile/data' and env['HOME'] == '/profile/home'
    assert not {'DBUS_SESSION_BUS_ADDRESS', 'DBUS_SYSTEM_BUS_ADDRESS', 'DISPLAY', 'WEBKIT_INSPECTOR_SERVER'} & env.keys()
    assert ('--tmpfs', '/run') in list(zip(launch, launch[1:]))
    assert '--bind' not in inspect and '/profile' not in inspect and '/candidate/workflow-desktop' not in inspect
    assert ('DISPLAY', ':99') in list(zip(inspect, inspect[1:]))
    assert '--server-num=' + inspect[inspect.index('DISPLAY') + 1][1:] in launch
    assert ('XAUTHORITY', '/control/Xauthority') in list(zip(inspect, inspect[1:]))
    assert inspect[-1] == '--'
`);
  assert.match(
    source('desktop/src-tauri/src/main.rs'),
    /fn main\(\)\s*\{\s*desktop_app::run\(\);\s*\}/u,
  );
  const host = source('desktop/src-tauri/src/desktop_app.rs');
  const handlers = host.match(
    /let builder = if inspecting \{\s*builder\.invoke_handler\(tauri::generate_handler!\[([^\]]+)\]\)\s*\} else \{\s*builder\.invoke_handler\(tauri::generate_handler!\[([^\]]+)\]\)\s*\};\s*builder\s*\.build\(/u,
  );
  assert.ok(handlers, 'missing exclusive native command handlers');
  assert.equal((host.match(/\.invoke_handler\(/gu) ?? []).length, 2);
  const [, allowlisted, production] = handlers;
  assert.match(production, /\bstart_run\b/u);
  assert.match(production, /\bsave_definition\b/u);
  assert.deepEqual(
    allowlisted
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    [
      'list_definitions',
      'load_definition',
      'list_configurations',
      'run_status',
      'queue_status',
      'list_run_history',
      'lifecycle::shutdown_preview',
      'lifecycle::shutdown_confirm',
      'lifecycle::shutdown_finish',
    ],
  );
  assert.match(
    host,
    /std::env::args_os\(\)\s*\.nth\(1\)\s*\.is_some_and\(\|arg\| arg == std::hint::black_box\("--wf-native-inspection-v1"\)\)/u,
  );
  assert.match(
    host,
    /if inspecting \{\s*if directory\.as_os_str\(\) != "\/profile\/data\/com\.workflowfactory\.desktop" \{\s*return Err\([^\n]+\n\s*\}\s*(?:\/\/[^\n]*\n\s*)?std::fs::create_dir\(&directory\)\?;\s*\} else \{\s*std::fs::create_dir_all\(&directory\)\?;/u,
  );
  assert.match(
    host,
    /let directory = app\.path\(\)\.app_data_dir\(\)\?;\s*if inspecting \{[\s\S]*?lifecycle::own\(app\.handle\(\), &directory\)\?[\s\S]*?initialize_storage\(&directory, inspecting\)/u,
  );
  const config = JSON.parse(source('desktop/src-tauri/tauri.conf.json'));
  assert.deepEqual(config.app.security.capabilities, ['main']);
  assert.equal(config.build.devUrl, undefined);
  assert.equal(config.build.frontendDist, '../dist');
});

test('native inspection refuses implicit launch and unreviewed bytes before spawning anything', () => {
  checkPython(String.raw`
    from hashlib import sha256
    binary = scratch / 'reviewed-build'; binary.write_bytes(b'\x7fELF\0--wf-native-inspection-v1\0')
    good = sha256(binary.read_bytes()).hexdigest()
    options = ['--scratch', str(scratch), '--binary', str(binary), '--sha256']
    with patch.object(m, 'check_host'), patch.object(m.subprocess, 'run') as boundary:
        scratch.chmod(0o750)
        try:
            m.main(['--launch', *options, good])
        except SystemExit as error:
            assert error.code == 2
        else:
            raise AssertionError('shared scratch admitted')
        finally:
            scratch.chmod(0o700)
        for argv in (options + [good], ['--launch', *options, '0' * 64]):
            try:
                m.main(argv)
            except SystemExit as error:
                assert error.code == 2, error
            else:
                raise AssertionError('unsafe launch admitted')
            assert sorted(p.name for p in scratch.iterdir()) == ['reviewed-build']
        split = scratch / 'split-marker'
        split.write_bytes(b'\x7fELF\0--wf-native-ins\0e-inspection-v1')
        try:
            m.main(['--launch', '--scratch', str(scratch), '--binary', str(split), '--sha256', sha256(split.read_bytes()).hexdigest()])
        except SystemExit as error:
            assert error.code == 2
        else:
            raise AssertionError('fragmented marker admitted')
        split.unlink()
        boundary.assert_not_called()
        boundary.return_value.returncode = 17
        assert m.main(['--launch', *options, good]) == 17
        boundary.assert_called_once()
        args, kwargs = boundary.call_args
        assert args[0][0] == '/usr/bin/bwrap' and args[0][-2:] == ['/candidate/workflow-desktop', '--wf-native-inspection-v1']
        assert kwargs['env'] == {} and kwargs['stdin'] == m.subprocess.DEVNULL
        assert kwargs['timeout'] == 600
        assert sorted(p.name for p in scratch.iterdir()) == ['reviewed-build']
`);
});
