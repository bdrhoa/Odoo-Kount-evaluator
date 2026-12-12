import socketserver, socket, select


class Forward(socketserver.BaseRequestHandler):
    def handle(self):
        with socket.create_connection(("web", 8069), 90) as peer:
            sockets = [peer, self.request]
            while ready := select.select(sockets, [], [], 90)[0]:
                for src in ready:
                    data = src.recv(65536)
                    if not data:
                        return
                    sockets[1 - sockets.index(src)].sendall(data)


socketserver.ThreadingTCPServer(("0.0.0.0", 8069), Forward).serve_forever()
