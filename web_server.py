"""Interface local de monitoramento. Execute com: python web_server.py."""

import argparse
import base64
import json
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit


BASE = Path(__file__).resolve().parent
DEMO = BASE / 'test' / 'gemini_generated_video_8d21d35f.mp4'
MODELO = BASE / 'resultados' / 'best.pt'
FPS = 5
ARQUIVOS = {
    '/': (BASE / 'web' / 'index.html', 'text/html; charset=utf-8'),
    '/estilo.css': (BASE / 'web' / 'estilo.css', 'text/css; charset=utf-8'),
    '/painel.js': (BASE / 'web' / 'painel.js', 'text/javascript; charset=utf-8'),
    '/demo.json': (BASE / 'web' / 'demo.json', 'application/json'),
    '/demo.mp4': (DEMO, 'video/mp4'),
}


class Analise:
    def __init__(self, zonas):
        import rastreio
        import zona

        self.rastreio = rastreio
        self.zona = zona
        self.zonas = [z for z in zonas if z.get('roi_pontos') or z['tipo'] == 'roi']
        if not self.zonas:
            raise ValueError('Configure uma zona de ocupação para camera_0 em config/zonas.yaml.')
        if not MODELO.is_file():
            raise ValueError('O modelo resultados/best.pt está ausente.')
        self.modelo = rastreio.carregar_modelo(str(MODELO))
        self.estado = {}

    def descrever_zonas(self):
        return [
            {'id': z['id'], 'capacidade': z['capacidade'],
             'pontos': z.get('roi_pontos') or z['pontos']}
            for z in self.zonas
        ]

    def medir(self, frame, agora=None):
        resultado = self.rastreio.rastrear(self.modelo, frame)
        caixas = self.rastreio.extrair_caixas(resultado)
        self.zona.atualizar_ocupacao(caixas, self.zonas, self.estado,
                                     agora=agora, frame_shape=frame.shape)
        return {
            z['id']: [self.estado[z['id']]['ocupacao'], round(self.estado[z['id']]['pct_area'], 2)]
            for z in self.zonas
        }


class PainelHandler(BaseHTTPRequestHandler):
    def origem_local(self):
        porta = self.server.server_port
        hosts = {f'127.0.0.1:{porta}', f'localhost:{porta}'}
        if porta == 80:
            hosts.update(('127.0.0.1', 'localhost'))
        host = self.headers.get('Host')
        origem = self.headers.get('Origin')
        return host in hosts and (origem is None or origem == f'http://{host}')

    def do_GET(self):
        self.servir_arquivo()

    def do_HEAD(self):
        self.servir_arquivo()

    def servir_arquivo(self):
        if not self.origem_local():
            self.send_error(403)
            return
        rota = urlsplit(self.path).path
        item = ARQUIVOS.get(rota)
        if item is None or not item[0].is_file():
            self.send_error(404)
            return
        arquivo, tipo = item
        tamanho = arquivo.stat().st_size
        inicio, fim = 0, tamanho - 1
        faixa = self.headers.get('Range') if rota == '/demo.mp4' else None
        if faixa:
            limites = re.fullmatch(r'bytes=(\d{0,18})-(\d{0,18})', faixa)
            if limites and limites[1]:
                inicio = int(limites[1])
                fim = min(fim, int(limites[2])) if limites[2] else fim
            elif limites and limites[2]:
                inicio = max(0, tamanho - int(limites[2]))
            if not limites or not any(limites.groups()) or inicio > fim:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{tamanho}')
                self.end_headers()
                return

        self.send_response(206 if faixa else 200)
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(fim - inicio + 1))
        if rota == '/demo.mp4':
            self.send_header('Accept-Ranges', 'bytes')
        if faixa:
            self.send_header('Content-Range', f'bytes {inicio}-{fim}/{tamanho}')
        self.end_headers()
        if self.command == 'HEAD':
            return
        with arquivo.open('rb') as origem:
            origem.seek(inicio)
            restante = fim - inicio + 1
            try:
                while restante:
                    trecho = origem.read(min(restante, 65536))
                    if not trecho:
                        break
                    self.wfile.write(trecho)
                    restante -= len(trecho)
            except (ConnectionError, TimeoutError):
                pass

    def do_POST(self):
        if self.path != '/api/webcam':
            self.send_error(404)
            return
        if not self.origem_local() or self.headers.get_content_type() != 'application/json':
            self.send_error(403)
            return

        self.send_response(200)
        self.send_header('Content-Type', 'application/x-ndjson; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        try:
            if not self.server.webcam_lock.acquire(blocking=False):
                self.enviar({'erro': 'A webcam já está em uso no painel. Tente novamente em instantes.'})
                return
            try:
                self.transmitir_webcam()
            finally:
                self.server.webcam_lock.release()
        except (ConnectionError, TimeoutError):
            pass

    def enviar(self, dados):
        self.wfile.write((json.dumps(dados, ensure_ascii=False) + '\n').encode('utf-8'))
        self.wfile.flush()

    def transmitir_webcam(self):
        camera = None
        try:
            import cv2
            import captura
            import zona

            camera = captura.abrir_fonte(self.server.indice_camera)
            if not camera.isOpened():
                self.enviar({'erro': 'Webcam indisponível. Verifique a conexão e as permissões da câmera.'})
                return
            analise = Analise(zona.carregar_zonas('camera_0'))
            self.enviar({'zonas': analise.descrever_zonas()})
            while True:
                inicio = time.monotonic()
                frame, agora = captura.capturar(camera)
                if frame is None:
                    raise ValueError('A webcam parou de fornecer imagens.')
                valores = analise.medir(frame, agora)
                ok, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 78])
                if not ok:
                    raise ValueError('Não foi possível preparar a imagem da webcam.')
                altura, largura = frame.shape[:2]
                self.enviar({'imagem': base64.b64encode(jpeg).decode('ascii'),
                             'largura': largura, 'altura': altura, 'valores': valores})
                time.sleep(max(0, 1 / FPS - (time.monotonic() - inicio)))
        except ImportError:
            self.enviar({'erro': 'Instale as dependências de requirements.txt e reinicie o servidor.'})
        except ValueError as erro:
            self.enviar({'erro': str(erro)})
        except (ConnectionError, TimeoutError):
            raise
        except Exception as erro:
            self.log_error('Falha na análise da webcam: %s', erro)
            self.enviar({'erro': 'A análise foi interrompida. Consulte o terminal para detalhes.'})
        finally:
            if camera is not None:
                camera.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--porta', type=int, default=8000)
    parser.add_argument('--camera', type=int, default=0, help='Índice da webcam local')
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.porta), PainelHandler) as servidor:
        servidor.indice_camera = args.camera
        servidor.webcam_lock = Lock()
        print(f'Visão Hotel disponível em http://127.0.0.1:{servidor.server_port}', flush=True)
        try:
            servidor.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
