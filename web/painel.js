const elemento = (id) => document.getElementById(id);
const video = elemento('video');
const webcam = elemento('webcam');
const botaoCamera = elemento('botao-camera');
const botaoZona = elemento('botao-zona');
const botaoPlay = elemento('botao-play');
const progresso = elemento('progresso');
const seletorZona = elemento('seletor-zona');
const demarcacao = elemento('demarcacao');
const botaoTema = elemento('botao-tema');
const esquemaSistema = window.matchMedia('(prefers-color-scheme: dark)');
const percentual = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

let demo;
let conexao;
let zonas = [];
let tamanho = [1280, 720];
let valores;
let zonaSelecionada;

function atualizarBotaoTema() {
  const tema = document.documentElement.dataset.tema;
  const escuro = tema ? tema === 'escuro' : esquemaSistema.matches;
  botaoTema.setAttribute('aria-pressed', String(escuro));
  botaoTema.title = escuro ? 'Ativar tema claro' : 'Ativar tema escuro';
  elemento('icone-tema').setAttribute('href', escuro ? '#icone-sol' : '#icone-lua');
  const cor = getComputedStyle(document.documentElement).backgroundColor;
  document.querySelector('meta[name="theme-color"]').content = cor;
}

botaoTema.addEventListener('click', () => {
  const tema = botaoTema.getAttribute('aria-pressed') === 'true' ? 'claro' : 'escuro';
  document.documentElement.dataset.tema = tema;
  atualizarBotaoTema();
  try {
    localStorage.setItem('visao-hotel-tema', tema);
  } catch {
    // A escolha continua ativa durante a visita.
  }
});
esquemaSistema.addEventListener('change', atualizarBotaoTema);
atualizarBotaoTema();

function nomeZona(id) {
  return id.replace(/[-_]/g, ' ').replace(/^./u, (letra) => letra.toLocaleUpperCase('pt-BR'));
}

function mostrarAviso(texto = '') {
  const aviso = elemento('aviso');
  aviso.textContent = texto;
  aviso.hidden = !texto;
}

function definirZonas(novasZonas) {
  zonas = novasZonas;
  zonaSelecionada = zonas[0];
  seletorZona.replaceChildren(...zonas.map(({ id }) => new Option(nomeZona(id), id)));
  seletorZona.hidden = zonas.length < 2;
  elemento('zona-nome').hidden = !seletorZona.hidden;
  exibirZona();
}

function exibirZona() {
  const nome = zonaSelecionada ? nomeZona(zonaSelecionada.id) : '—';
  elemento('zona-nome').textContent = nome;
  elemento('camera-zona').textContent = nome;
  elemento('capacidade').textContent = zonaSelecionada
    ? `Capacidade configurada: ${zonaSelecionada.capacidade} ${zonaSelecionada.capacidade === 1 ? 'pessoa' : 'pessoas'}`
    : 'Capacidade configurada: —';
  desenharZona();
  exibirMedicoes();
}

function desenharZona() {
  const [largura, altura] = tamanho;
  demarcacao.setAttribute('viewBox', `0 0 ${largura} ${altura}`);
  elemento('poligono').setAttribute('points', zonaSelecionada?.pontos.map((ponto) => ponto.join(',')).join(' ') ?? '');
  demarcacao.style.visibility = botaoZona.getAttribute('aria-pressed') === 'true' ? 'visible' : 'hidden';
}

function exibirMedicoes() {
  const medicao = zonaSelecionada && valores?.[zonaSelecionada.id];
  elemento('pessoas').textContent = medicao?.[0] ?? '—';
  elemento('area').textContent = medicao ? `${percentual.format(medicao[1])}%` : '—';
  elemento('medidor').value = medicao?.[1] ?? 0;
}

function tempo(segundos) {
  const inteiro = Math.floor(Number.isFinite(segundos) ? segundos : 0);
  return `${Math.floor(inteiro / 60)}:${String(inteiro % 60).padStart(2, '0')}`;
}

function atualizarReproducao() {
  const { currentTime, duration } = video;
  elemento('corrente').textContent = tempo(currentTime);
  elemento('duracao').textContent = tempo(duration);
  progresso.max = Number.isFinite(duration) ? duration : 0;
  progresso.value = currentTime;
  progresso.setAttribute('aria-valuetext', `${tempo(currentTime)} de ${tempo(duration)}`);
  progresso.style.setProperty('--avanco', `${duration ? 100 * currentTime / duration : 0}%`);
  if (demo && !conexao) {
    const quadro = Math.min(demo.quadros.length - 1, Math.floor(currentTime * demo.fps));
    valores = demo.quadros[quadro];
    exibirMedicoes();
  }
}

function atualizarBotaoPlay() {
  const reproduzindo = !video.paused && !video.ended;
  botaoPlay.setAttribute('aria-label', reproduzindo ? 'Pausar' : 'Reproduzir');
  elemento('play-icone').setAttribute('href', reproduzindo ? '#icone-pausar' : '#icone-play');
}

async function alternarReproducao() {
  if (!video.paused) {
    video.pause();
    return;
  }
  if (video.ended) video.currentTime = 0;
  try {
    await video.play();
  } catch {
    if (!conexao) mostrarAviso('Não foi possível reproduzir o vídeo de exemplo.');
  }
}

function definirModo(aoVivo) {
  video.hidden = aoVivo;
  elemento('reproducao').hidden = aoVivo;
  elemento('espera').hidden = !aoVivo;
  elemento('acao-camera').textContent = aoVivo ? 'Parar webcam' : 'Analisar webcam';
  elemento('icone-modo').setAttribute('href', aoVivo ? '#icone-parar' : '#icone-camera');
  elemento('titulo-camera').textContent = aoVivo ? 'Câmera ao vivo' : 'Vídeo de exemplo';
  elemento('modo').textContent = aoVivo ? 'Conectando' : 'Demonstração';
}

function sairDaWebcam(aviso) {
  conexao?.abort();
  conexao = undefined;
  webcam.hidden = true;
  webcam.removeAttribute('src');
  elemento('imagem').style.removeProperty('--proporcao');
  tamanho = demo?.tamanho ?? [1280, 720];
  valores = undefined;
  definirModo(false);
  definirZonas(demo?.zonas ?? []);
  atualizarReproducao();
  mostrarAviso(aviso);
}

function exibirMensagem(dados) {
  if (dados.erro) throw new Error(dados.erro);
  if (dados.zonas) definirZonas(dados.zonas);
  if (!dados.imagem) return;

  if (webcam.hidden || dados.largura !== tamanho[0] || dados.altura !== tamanho[1]) {
    tamanho = [dados.largura, dados.altura];
    elemento('imagem').style.setProperty('--proporcao', tamanho.join(' / '));
    elemento('espera').hidden = true;
    elemento('modo').textContent = 'Ao vivo';
    webcam.hidden = false;
    desenharZona();
  }
  webcam.src = `data:image/jpeg;base64,${dados.imagem}`;
  valores = dados.valores;
  exibirMedicoes();
}

async function iniciarWebcam() {
  const sessao = new AbortController();
  conexao = sessao;
  video.pause();
  valores = undefined;
  definirZonas([]);
  mostrarAviso();
  definirModo(true);

  try {
    const resposta = await fetch('/api/webcam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: sessao.signal,
    });
    if (!resposta.ok || !resposta.body) throw new Error('O servidor local de análise está indisponível.');
    const leitor = resposta.body.pipeThrough(new TextDecoderStream()).getReader();
    let pendente = '';
    try {
      while (conexao === sessao) {
        const { value, done } = await leitor.read();
        if (done || conexao !== sessao) break;
        const mensagens = (pendente + value).split('\n');
        pendente = mensagens.pop();
        for (const mensagem of mensagens) {
          if (mensagem) exibirMensagem(JSON.parse(mensagem));
        }
      }
    } finally {
      leitor.releaseLock();
    }
    if (conexao === sessao) sairDaWebcam('A conexão com a webcam foi encerrada.');
  } catch (erro) {
    if (conexao === sessao) {
      const mensagem = erro instanceof TypeError ? 'Falha de conexão com o servidor local.' : erro.message;
      sairDaWebcam(mensagem);
    }
  }
}

botaoCamera.addEventListener('click', () => conexao ? sairDaWebcam() : iniciarWebcam());
botaoZona.addEventListener('click', () => {
  const ativa = botaoZona.getAttribute('aria-pressed') === 'true';
  botaoZona.setAttribute('aria-pressed', String(!ativa));
  desenharZona();
});
seletorZona.addEventListener('change', () => {
  zonaSelecionada = zonas.find(({ id }) => id === seletorZona.value);
  exibirZona();
});
botaoPlay.addEventListener('click', alternarReproducao);
progresso.addEventListener('input', () => { video.currentTime = Number(progresso.value); });

function liberarReproducao() {
  botaoPlay.disabled = false;
  progresso.disabled = false;
  atualizarReproducao();
}

video.addEventListener('loadedmetadata', liberarReproducao);
for (const evento of ['timeupdate', 'seeked', 'durationchange']) video.addEventListener(evento, atualizarReproducao);
for (const evento of ['play', 'pause', 'ended']) video.addEventListener(evento, atualizarBotaoPlay);
video.addEventListener('error', () => mostrarAviso('Vídeo de exemplo indisponível. Confira o terminal do servidor.'));
if (video.readyState >= 1) liberarReproducao();

try {
  const resposta = await fetch('/demo.json');
  if (!resposta.ok) throw new Error('Medições da demonstração indisponíveis');
  demo = await resposta.json();
  if (!conexao) {
    tamanho = demo.tamanho;
    definirZonas(demo.zonas);
    atualizarReproducao();
  }
} catch {
  if (!conexao) mostrarAviso('As medições do vídeo de exemplo estão indisponíveis.');
}
