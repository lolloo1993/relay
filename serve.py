"""Serve this folder on http://localhost:8765 and tell the browser never to keep old copies."""
import functools
import http.server
import os


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    folder = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(Handler, directory=folder)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler) as server:
        print("Relay is at http://localhost:8765 - keep this window open")
        server.serve_forever()
