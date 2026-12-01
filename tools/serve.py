from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class Handler(SimpleHTTPRequestHandler):
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map,
                          **{'.js': 'text/javascript', '.mjs': 'text/javascript'})

with ThreadingHTTPServer(('127.0.0.1', 8767), partial(Handler, directory='dist')) as server:
    server.serve_forever()
