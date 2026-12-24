"""Adaptador local de una pregunta por turno, exclusivamente para el hogar ficticio."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import time

run = runpy.run_path(str(Path(__file__).with_name('neutrino-check.py')))['run']


def qwen(prompt):
    script = Path(__file__).with_name('qwen-check.mjs')
    result = subprocess.run(['node', script, '--fixture', '--compact', '--cherry-demo', '--stdin-demo'],
                            input=prompt, text=True, capture_output=True, timeout=100, check=True)
    for line in result.stdout.splitlines():
        if line.startswith('{"answer":'):
            return json.loads(line)['answer']
    raise ValueError('No se obtuvo respuesta de Qwen.')


class Chat(BaseHTTPRequestHandler):
    def do_POST(self):
        self.connection.settimeout(10)
        if (self.path != '/v1/chat/completions' or self.headers.get('Origin')
                or self.headers.get('Host') != '127.0.0.1:18092'
                or self.headers.get_content_type() != 'application/json'):
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= 65536:
                return self.send_error(413)
            body = json.loads(self.rfile.read(size))
            if body['model'] not in ('neutrino-2', 'qwen3.5-9b'):
                return self.send_error(400)
            prompt = next(m['content'] for m in reversed(body['messages']) if m['role'] == 'user')
            if isinstance(prompt, list):
                prompt = ' '.join(p['text'] for p in prompt if p['type'] == 'text')
            if not isinstance(prompt, str) or not 1 <= len(prompt) <= 500:
                return self.send_error(400)
            with tempfile.TemporaryFile() as log:
                answer = qwen(prompt) if body['model'] == 'qwen3.5-9b' else run(1, log, prompt=prompt)
        except (Exception, SystemExit) as error:
            print(error, flush=True)
            return self.send_error(503)
        stream = body.get('stream', False)
        chunk = dict(id='chatcmpl-demo', created=int(time.time()), model=body['model'],
                     object='chat.completion.chunk' if stream else 'chat.completion')
        msg = dict(role='assistant', content=answer)
        def packet(choice):
            return json.dumps(dict(chunk, choices=[dict(index=0, **choice)]))
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream' if stream else 'application/json')
        self.end_headers()
        if stream:
            data = 'data: ' + packet(dict(delta=msg, finish_reason=None))
            data += '\n\ndata: ' + packet(dict(delta={}, finish_reason='stop')) + '\n\ndata: [DONE]\n\n'
        else:
            data = packet(dict(message=msg, finish_reason='stop'))
        self.wfile.write(data.encode())
        time.sleep(4)


if __name__ == '__main__':
    with HTTPServer(('127.0.0.1', 18092), Chat) as server:
        server.serve_forever()
