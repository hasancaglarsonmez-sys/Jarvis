"""Tek kopya: tepside kalan eski Jarvis yeni sürümü gölgelemesin."""
import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from jarvis.instance import handover, port_free, probe


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def fake_jarvis(version, calls):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            body = json.dumps({"name": "Jarvis", "version": version}).encode()
            self.send_response(200); self.end_headers(); self.wfile.write(body)

        def do_POST(self):
            calls.append(self.path)
            self.send_response(200); self.end_headers(); self.wfile.write(b'{"ok":true}')
            if self.path == "/api/app/quit":
                threading.Thread(target=srv.shutdown).start()

    port = free_port()
    srv = HTTPServer(("127.0.0.1", port), H)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return port, srv, t


def test_free_port():
    p = free_port()
    assert probe(p) is None and handover(p, "1.1.0") == "free"


def test_same_version_shows_existing_window():
    calls = []
    port, srv, _ = fake_jarvis("1.1.0", calls)
    try:
        assert handover(port, "1.1.0") == "shown" and calls == ["/api/app/show"]
    finally:
        srv.shutdown(); srv.server_close()


def test_old_version_is_replaced():
    calls = []
    port, srv, t = fake_jarvis("1.0.0", calls)
    orig = srv.shutdown

    def shutdown():
        orig(); srv.server_close()
    srv.shutdown = shutdown
    assert handover(port, "1.1.0") == "replaced"
    assert calls == ["/api/app/quit"] and port_free(port)


def test_other_program_on_port_is_busy():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); s.listen()
        assert handover(s.getsockname()[1], "1.1.0") == "busy"
