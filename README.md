# YOLO + LGPD — Visão Computacional para Hotelaria

**Identificação do projeto:** `YOLO + LGPD`  
Detecção de **corpo/silhueta** com YOLO (CrowdHuman) para analytics de fluxo — **zero biometria**, em conformidade com a LGPD.

Sistema que transforma câmeras do hotel em sensores de negócio: contagem, ocupação e (nas próximas fases) permanência por zona. Frames não são gravados; IDs do ByteTrack existem só em RAM.

[Abra o painel web no seu computador](#painel-web--visão-hotel).

---

## Recorte LGPD (obrigatório)

- Só detecção de corpo — sem face, Re-ID, embedding ou identificação nominal
- Frames voláteis: inferência em memória, sem `imwrite` / gravação de vídeo de pessoas
- Saída apenas agregada (contagens); nenhum `track_id` persistido
- Dependência `opencv-python` (não `opencv-contrib-python`, para não puxar `cv2.face`)

Documentação legal e de produto: `docs/DOCUMENTACAO_PROJETO_E_LGPD/`.

---

## Estrutura

```text
yolo-lgpd/
├── main.py                 --> Orquestração: captura → rastreio → zonas → overlay
├── captura.py              --> Fonte (webcam/arquivo/RTSP) + capture_ts
├── rastreio.py             --> YOLO + ByteTrack efêmero (classe 0 = corpo)
├── overlay.py              --> Caixas, HUD, tripwires, ROIs, contadores in-place
├── zona.py                 --> Ocupação ROI (tripwire bidirecional opcional) + reset/reconciliação
├── web_server.py           --> Servidor local do painel e da análise ao vivo
├── web/                    --> Página, estilos e medições da demonstração
├── config/
│   ├── data.yaml           --> Dataset (classe: person)
│   └── zonas.yaml          --> Zonas por camera_id (tripwire + ROI + capacidade)
├── models/                 --> Pesos base (yolo26n.pt)
├── resultados/best.pt      --> Detector de corpo treinado (CrowdHuman)
├── scripts/                --> Download CrowdHuman, treino, validação, pipeline
├── tests/                  --> Privacidade, integração, zonas, contratos
└── docs/                   --> LGPD, arquitetura, plano v1
```

---

## Funcionalidades (Fase 1 + 2)

| Módulo | O que faz |
|--------|-----------|
| **Detecção + Rastreio** | YOLO corpo + ByteTrack em RAM, IDs efêmeros |
| **Tripwire (opcional)** | Linha bidirecional (ENTROU/SAIU) com debounce 3 frames + hysteresis 15px — suporte mantido, desabilitado no padrão atual |
| **Ocupação ROI** | Recontagem geométrica frame-a-frame (bottom-center no polígono) |
| **Resets** | Meia-noite local OU vazio > 10 min → zera contadores + limpa `crossed` |
| **Reconciliação** | Reabertura de fonte limpa `track_states` inteiro |
| **Overlay** | Tripwires (verde/vermelho), ROIs (azul alpha 0.2), cards IN/OUT/OCUP |
| **Privacidade** | Zero escrita em disco, zero biometria, auditoria automatizada |

---

## Como usar

### Painel web · Visão Hotel

#### Abrir a demonstração

Você precisa do **Python 3**. A demonstração usa o vídeo sintético e as medições
que já acompanham o projeto.

1. No GitHub, baixe o ZIP do repositório e extraia a pasta, ou clone com Git.

   ```bash
   git clone https://github.com/DaviCarreiro/vis-o-computacional.git
   cd vis-o-computacional
   ```

2. Abra o terminal na pasta que contém `web_server.py`. Inicie o servidor com o
   comando do seu sistema.

   **Windows (PowerShell)**

   ```powershell
   py -3 web_server.py
   ```

   Se `py` estiver indisponível, use `python web_server.py`.

   **macOS ou Linux**

   ```bash
   python3 web_server.py
   ```

3. Deixe o terminal aberto e acesse [http://127.0.0.1:8000](http://127.0.0.1:8000)
   no navegador do mesmo computador. Clique em **Reproduzir** para ver o vídeo.
   Use **Mostrar zona** para alternar o contorno e o ícone de lua ou sol para
   trocar o tema. A escolha do tema fica salva no navegador.

Para encerrar o servidor, pressione `Ctrl+C` no terminal.

#### Usar a webcam

Para processar a câmera ao vivo, use o Python 3.13, versão utilizada nos testes.
Crie um ambiente virtual e instale as dependências antes de iniciar o painel.

**Windows (PowerShell)**

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe web_server.py
```

**macOS ou Linux**

```bash
python3.13 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python web_server.py
```

Abra [http://127.0.0.1:8000](http://127.0.0.1:8000) e clique em **Analisar webcam**.
O índice padrão da câmera é `0`. Acrescente `--camera 1` ao comando do servidor
para escolher a segunda webcam local. A demarcação vem de `camera_0` em
`config/zonas.yaml` e deve ser calibrada para o enquadramento da webcam escolhida.
Os quadros são enviados temporariamente ao painel local e a análise ao vivo
não grava vídeo.

Para recalcular as medições do vídeo sintético, execute
`python -m scripts.gerar_demo_web` com as dependências instaladas.

### Inferência em tempo real (webcam ou vídeo)

```bash
./.venv/bin/python main.py                    # webcam padrão (índice 0)
./.venv/bin/python main.py 1                  # índice da câmera
./.venv/bin/python main.py caminho/video.mp4  # arquivo de vídeo
```

Pressione **`q`** para encerrar ou **`r`** para resetar contadores em execução.

### Calibrar / Demarcar Zonas ROI Interativamente (com o mouse)

Para demarcar o polígono de uma zona clicando diretamente na tela da webcam ou de um vídeo:

```bash
# Abre a webcam e permite clicar nos pontos da zona
./.venv/bin/python scripts/demarcar_zona.py 0

# Ou especificando câmera, nome da zona ou arquivo de vídeo
./.venv/bin/python scripts/demarcar_zona.py 0 --camera camera_0 --zona hall
./.venv/bin/python scripts/demarcar_zona.py video.mp4 --camera camera_0 --zona entrada
```

**Recursos e atalhos na janela de calibração:**
- **Clique com Botão Esquerdo:** adiciona um novo vértice no polígono.
- **Clique + Arrastar sobre ponto existente (círculo verde):** edita/move a posição de qualquer ponto sem precisar recomeçar.
- **`a` (Alinhamento Automático):** alinha arestas ortogonais automaticamente (endireita linhas quase horizontais ou verticais).
- **`r` (Retângulo Perfeito):** converte instantaneamente os pontos em um retângulo reto perfeito (bounding box).
- **`u` (Desfazer):** desfaz o último ponto adicionado.
- **`s` (Salvar):** salva as coordenadas em `config/zonas.yaml` e encerra.
- **`c` (Limpar):** apaga todos os pontos.
- **`q` ou ESC:** cancela e sai sem salvar alterações.

### Testes

```bash
./.venv/bin/python -m pytest                  # suite completa de testes
./.venv/bin/python -m pytest tests/test_zona.py -q  # testes de zona e interseção
```

### Visualizar zonas (sem rodar vídeo)

```bash
python entender_zonas.py          # gera zonas_visualizacao.png
```

### Treinar / validar o detector de corpo

```bash
python scripts/download_and_convert_crowdhuman.py
python scripts/train_body.py
python scripts/validate_body.py
```

* **Resolução (`imgsz`):** `640x640`
* **Batch:** `8`
* **Épocas:** `300` com *cosine learning rate decay*
