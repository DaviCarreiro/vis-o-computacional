"""Recalcula as medições agregadas do vídeo sintético incluído no projeto."""

import json

import cv2

import captura
from web_server import Analise, BASE, DEMO, FPS


def main():
    # Coordenadas em pixels do vídeo de exemplo (1280 × 720).
    zonas = [{'id': 'hall', 'tipo': 'roi', 'capacidade': 50,
              'pontos': [[144, 381], [992, 381], [1236, 688], [44, 688]]}]
    analise = Analise(zonas)
    fonte = captura.abrir_fonte(str(DEMO))
    if not fonte.isOpened():
        fonte.release()
        raise RuntimeError(f'Vídeo de exemplo indisponível: {DEMO}')

    fps_video = fonte.get(cv2.CAP_PROP_FPS)
    quadros = []
    indice = 0
    tamanho = None
    try:
        if fps_video < FPS:
            raise ValueError(f'O vídeo de exemplo precisa de pelo menos {FPS} quadros por segundo.')
        while True:
            frame, instante = captura.capturar(fonte)
            if frame is None:
                break
            if indice == round(len(quadros) * fps_video / FPS):
                tamanho = [frame.shape[1], frame.shape[0]]
                quadros.append(analise.medir(frame, instante))
            indice += 1
    finally:
        fonte.release()

    if not quadros:
        raise RuntimeError('O vídeo de exemplo não contém quadros legíveis.')
    saida = BASE / 'web' / 'demo.json'
    dados = {'fps': FPS, 'tamanho': tamanho, 'zonas': analise.descrever_zonas(), 'quadros': quadros}
    saida.write_text(json.dumps(dados, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(quadros)} medições agregadas salvas em {saida}')


if __name__ == '__main__':
    main()
