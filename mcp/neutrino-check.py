"""Ensayo con datos ficticios en macOS. Una instancia efímera de Fermion por pregunta."""
import json
import os
import socket
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parent
HOME = Path.home() / '.local/share/control-gastos-neutrino'
PORT = 18091
URL = f'http://127.0.0.1:{PORT}/v1/models'
ENV = dict(os.environ, FERMION_NO_PREFIX_AUTOWARM='1', COLLIDER_NO_PREFIX_CACHE='1',
           FV51_PREFILL_CHUNK='64', HF_HUB_OFFLINE='1',
           FERMION_NEUTRINO2_MODEL=str(HOME / 'model/neutrino-2-mac.weights'))


def pressure():
    return int(subprocess.check_output(['sysctl', '-n', 'kern.memorystatus_vm_pressure_level']))


def stop(proc):
    if proc is not None and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def ready():
    try:
        with urllib.request.urlopen(URL, timeout=1) as response:
            return any(m['id'] == 'neutrino-2' for m in json.load(response)['data'])
    except OSError:
        return False


def run(question, log, mode='--lean', prompt=None):
    if pressure() != 1:
        sys.exit('Sin margen de memoria para iniciar el ensayo.')
    with socket.socket() as sock:
        if sock.connect_ex(('127.0.0.1', PORT)) == 0:
            sys.exit('El puerto de prueba ya está ocupado.')
    try:
        with urllib.request.urlopen('http://127.0.0.1:1234/api/v1/models', timeout=2) as response:
            if any(m.get('loaded_instances') for m in json.load(response)['models']):
                sys.exit('Libera los modelos cargados en LM Studio antes de iniciar.')
    except ConnectionRefusedError:
        pass
    except urllib.error.URLError as error:
        if not isinstance(error.reason, ConnectionRefusedError):
            sys.exit('No se pudo verificar el estado de LM Studio.')
    cmd = [HOME / 'bin/fermion', 'serve', 'neutrino-2', '--ctx', '2048',
           '--kv', 'compact', '--effort', 'none', '--no-spec', '--no-session',
           '--host', '127.0.0.1', '--port', str(PORT)]
    start = time.monotonic()
    server = subprocess.Popen(cmd, cwd=HOME, env=ENV, stdout=log, stderr=log)
    test = warning = None
    try:
        while server.poll() is None:
            now = time.monotonic()
            level = pressure()
            warning = (warning or now) if level > 1 else None
            if level >= 4 or (warning and now - warning >= 12):
                sys.exit('Ensayo detenido por presión de memoria.')
            if now - start > 100:
                sys.exit('Tiempo de prueba agotado.')
            if test is None and ready():
                args = ['node', ROOT / 'qwen-check.mjs', '--model=neutrino-2',
                        '--fixture', '--compact', mode]
                if prompt is None:
                    test = subprocess.Popen(args + [f'--question={question}'])
                else:
                    test = subprocess.Popen(args + ['--stdin-demo'], stdin=subprocess.PIPE,
                                            stdout=subprocess.PIPE, stderr=log)
                    test.stdin.write(prompt.encode())
                    test.stdin.close()
            if test is not None and test.poll() is not None:
                if prompt is not None:
                    for line in test.stdout.read().decode().splitlines():
                        if line.startswith('{"answer":'):
                            return json.loads(line)['answer']
                    raise ValueError('El modelo no pudo completar la consulta.')
                return test.returncode
            time.sleep(0.35)
        sys.exit('Fermion terminó antes de completar la prueba.')
    finally:
        stop(test)
        stop(server)
        if server.returncode not in (0, -15, 143):
            log.seek(0)
            print(log.read()[-600:].decode(errors='replace'), file=sys.stderr)
            if sys.exc_info()[0] is None:
                sys.exit('Fermion terminó con error.')


if __name__ == '__main__':
    if sys.platform != 'darwin' or not (ROOT / 'dist/check.mjs').exists():
        sys.exit('Necesitas macOS y ejecutar npm --prefix mcp test primero.')
    if not (HOME / 'bin/fermion').is_file() or not Path(ENV['FERMION_NEUTRINO2_MODEL']).is_file():
        sys.exit(f'Faltan Fermion o los pesos de Neutrino-2 en {HOME}.')
    mode = '--lean'
    if '--cherry-demo' in sys.argv:
        mode = '--cherry-demo'
        sys.argv.remove(mode)
    if len(sys.argv) > 2 or (len(sys.argv) == 2 and sys.argv[1] not in list('12345')):
        sys.exit('Usa un número de pregunta del 1 al 5.')
    selected = [int(sys.argv[1])] if len(sys.argv) == 2 else range(1, 6)
    failed = False
    for number in selected:
        with tempfile.TemporaryFile() as output:
            failed |= run(number, output, mode) != 0
        time.sleep(4)
    sys.exit(int(failed))
