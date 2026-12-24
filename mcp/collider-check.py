"""Prueba de Collider con Neutrino-2 ya cargado y el hogar ficticio por stdio."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parent
URL = 'http://127.0.0.1:8000'
SYSTEM = (
    'Consulta el hogar ficticio antes de responder en español en 90 palabras o menos. '
    'Usa solo los argumentos necesarios. Para gastos y comparaciones usa el resumen del mes. '
    'Filtra por nombre solo si se pide una categoría. Para sugerir recortes solicita la '
    'simulación, propone una acción concreta y distingue las alternativas sobre el total. '
    'En tarjetas separa vencidos, confirmados y estimados. En mensualidades menciona solo '
    'los próximos finales. Usa la fecha del resultado.'
)
CASES = [
    ('¿Cuánto hemos gastado este mes en supermercado?', 'get_summary'),
    ('¿En qué categoría aumentaron más nuestros gastos?', 'get_summary'),
    ('¿Qué tarjetas tenemos pendientes de pago?', 'get_upcoming_payments'),
    ('¿Qué mensualidades terminan próximamente?', 'get_installments'),
    ('¿Qué gastos podríamos reducir?', 'get_summary'),
]


def pressure():
    return int(subprocess.check_output(['sysctl', '-n', 'kern.memorystatus_vm_pressure_level']))


def health():
    try:
        with urllib.request.urlopen(URL + '/health', timeout=3) as r:
            info = json.load(r)
    except (OSError, ValueError):
        sys.exit('No se pudo consultar Fermion en ' + URL)
    if info.get('model') != 'neutrino-2' or info.get('status') != 'ok':
        sys.exit('Se requiere Neutrino-2 activo en ' + URL)
    return info


def ask(question, expected):
    if pressure() != 1:
        sys.exit('Presión de memoria elevada. Se conserva la sesión existente.')
    print(question, flush=True)
    cmd = [
        'collider', 'cli', '--no-autostart', '--base-url', URL + '/v1',
        '--model', 'neutrino-2', '--api-key', 'fermion-local',
        '--no-tools', '--mcp-config', ROOT / 'collider-demo.json',
        '--effort', 'none', '--temp', '0', '--max-tokens', '240',
        '--max-steps', '2', '--hide-thinking', '--system', SYSTEM, '--', question,
    ]
    start = time.monotonic()
    warning = None
    with tempfile.TemporaryFile(mode='w+') as log:
        process = subprocess.Popen(cmd, cwd=ROOT.parent, stdout=log, stderr=log,
                                   env=dict(os.environ, COLLIDER_SHOW_STATS='1'))
        try:
            while process.poll() is None:
                now = time.monotonic()
                level = pressure()
                warning = (warning or now) if level > 1 else None
                if level >= 4 or (warning and now - warning >= 10):
                    sys.exit('Prueba detenida por presión de memoria.')
                if now - start > 60:
                    sys.exit('Tiempo agotado en la consulta.')
                time.sleep(0.25)
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
        log.seek(0)
        output = log.read()
    print(output.strip())
    print(f'{time.monotonic() - start:.2f} s · {health()["phys_footprint_gb"]} GB en Fermion\n', flush=True)
    # El código de salida de Collider también puede ser cero sin una llamada MCP.
    calls = re.findall(r'^\s*⚙ (\w+)\(.*?\)\s+\(\d+ chars,', output, re.M)
    return (process.returncode == 0 and (expected in calls if expected else bool(calls))
            and ', error)' not in output
            and '[Stopped' not in output and not re.search(r'^✗', output, re.M))


if __name__ == '__main__':
    if sys.platform != 'darwin' or not (ROOT / 'dist/check.mjs').is_file():
        sys.exit('Necesitas macOS y ejecutar npm --prefix mcp test primero.')
    cases = CASES
    if len(sys.argv) == 2 and sys.argv[1] in list('12345'):
        cases = [CASES[int(sys.argv[1]) - 1]]
    elif len(sys.argv) == 3 and sys.argv[1] == '--pregunta' and 0 < len(sys.argv[2].strip()) <= 500:
        cases = [(sys.argv[2].strip(), None)]
    elif len(sys.argv) != 1:
        sys.exit('Usa un número del 1 al 5, --pregunta "texto" (máximo 500 caracteres) o nada para las cinco.')
    info = health()
    print(f'Neutrino-2 · {info["max_seq"]} tokens · {info["kv_label"]} · hogar ficticio')
    passed = sum(ask(*case) for case in cases)
    print(f'Consultas MCP sin errores detectados: {passed}/{len(cases)}.')
    print('Revisa los datos de las respuestas con las referencias del README.')
    sys.exit(int(passed != len(cases)))
