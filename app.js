// =========================================================
// CONFIGURAÇÕES
// =========================================================
const CONFIG = {
    playlistUrl: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/playlist.json',
    atualizarPlaylistMin: 5,
    transicaoMs: 1500,
    duracaoPadraoImagemSeg: 10,
    timeoutCarregamentoMs: 20000,
    reiniciarPaginaAs: null,

    // Clima (Open-Meteo)
    cidade: 'Vargem Grande Paulista',
    latitude: -23.5997,
    longitude: -47.0233,
    atualizarClimaMin: 15,

    // Aniversariantes
    aniversariantesUrl: './aniversariantes_dezembro_adp_ordenado.csv',
    atualizarAnivMin: 30
};

// =========================================================
// PLAYLIST PADRÃO
// =========================================================
const PLAYLIST_PADRAO = [
    {
        tipo: 'image',
        url: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/Aviso+Sala+Reuni%C3%A3o.png'
    },
    {
        tipo: 'video',
        url: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/RH+-+V%C3%ADdeo+.mp4'
    },
    {
        tipo: 'video',
        url: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/Outubro+Rosa.mp4',
        duracao: 30,
        dataInicio: '29/09/2026 15:10:00',
        dataFim: '09/10/2026 18:15:00'
    },
    {
        tipo: 'video',
        url: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/Plant%C3%A3o+de+D%C3%BAvidas.mp4',
        duracao: 40,
        dataInicio: '29/09/2026 15:10:00',
        dataFim: '09/10/2026 18:15:00'
    },
    {
        tipo: 'video',
        url: 'https://dblpl.s3.us-east-1.amazonaws.com/TV-Corporativa/Novos+Brigadistas+(1).mp4',
        duracao: 20,
        dataInicio: '29/09/2026 15:10:00',
        dataFim: '09/10/2026 18:15:00'
    }
];

// =========================================================
// LÓGICA DA PLAYLIST
// =========================================================
const $ = id => document.getElementById(id);
const container = $('media-container');
const RECHECAGEM_UNICA_MS = 30000;

let playlist = PLAYLIST_PADRAO;
let indexAtual = -1;
let elementoAtual = null;
let timer = null;
let geracao = 0;
let wakeLock = null;
let iniciada = false;
let climaAtual = null;
let modoExibicaoConfigurado = 'lateral';

document.documentElement.style.setProperty(
    '--transicao',
    CONFIG.transicaoMs + 'ms'
);

function converterDataBR(str) {
    if (!str) return null;

    const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/
        .exec(String(str).trim());

    if (!m) {
        console.warn('Data inválida (use DD/MM/AAAA HH:MM:SS):', str);
        return null;
    }

    const [, dia, mes, ano, h = 0, min = 0, seg = 0] = m;

    return new Date(+ano, +mes - 1, +dia, +h, +min, +seg);
}

function estaNoPeriodo(media, agora) {
    const inicio = converterDataBR(media.dataInicio);
    const fim = converterDataBR(media.dataFim);

    if (inicio && inicio > agora) return false;
    if (fim && fim < agora) return false;

    return true;
}

function itemValido(m) {
    if (!m) return false;

    if (m.tipo === 'widget') {
        if (m.widget === 'mensagem') {
            return typeof m.mensagem === 'string' && m.mensagem.trim().length > 0;
        }

        return [
            'relogio', 'contagem-regressiva', 'clima', 'aniversariantes',
            'proximos-aniversariantes'
        ].includes(m.widget);
    }

    return (m.tipo === 'image' || m.tipo === 'video') &&
        typeof m.url === 'string';
}

function listarValidos() {
    const agora = new Date();
    const validos = [];

    playlist.forEach((m, i) => {
        if (itemValido(m) && estaNoPeriodo(m, agora)) {
            validos.push(i);
        }
    });

    return validos;
}

function proximoIndice(atual, validos) {
    if (!validos.length) return -1;

    const seguinte = validos.find(i => i > atual);

    return seguinte !== undefined ? seguinte : validos[0];
}

function criarWidget(media) {
    const el = document.createElement('section');
    el.className = 'media-item widget-item widget-' + media.widget;

    const conteudo = document.createElement('div');
    conteudo.className = 'widget-conteudo';

    const rotulo = document.createElement('div');
    rotulo.className = 'widget-rotulo';

    const titulo = document.createElement('h2');
    titulo.className = 'widget-titulo';

    const principal = document.createElement('div');
    principal.className = 'widget-principal';

    conteudo.append(rotulo, titulo, principal);
    el.appendChild(conteudo);

    if (media.widget === 'relogio') {
        rotulo.textContent = 'TV Corporativa';
        titulo.textContent = 'Horário e data';
        principal.className = 'widget-principal widget-relogio-dados';
        principal.innerHTML = '<div class="widget-hora"></div><div class="widget-data"></div>';
    } else if (media.widget === 'contagem-regressiva') {
        rotulo.remove();
        titulo.classList.add('widget-contagem-titulo');
        titulo.textContent = media.tituloContagem || '';
        titulo.hidden = !media.tituloContagem;
        principal.classList.add('widget-contagem-regressiva');

        const alvo = converterDataBR(media.dataAlvo);
        const legenda = document.createElement('div');
        legenda.className = 'widget-data';

        const unidades = [
            ['dias', 'Dias'],
            ['horas', 'Horas'],
            ['minutos', 'Minutos'],
            ['segundos', 'Segundos']
        ];
        const valores = {};

        unidades.forEach(([chave, rotuloUnidade]) => {
            const unidade = document.createElement('div');
            unidade.className = 'widget-contagem-unidade';

            const valor = document.createElement('span');
            valor.className = 'widget-contagem-valor';
            valor.textContent = '--';

            const nome = document.createElement('span');
            nome.className = 'widget-contagem-rotulo';
            nome.textContent = rotuloUnidade;

            unidade.append(valor, nome);
            principal.appendChild(unidade);
            valores[chave] = valor;
        });

        if (!alvo) {
            legenda.textContent = 'Configure a data final no painel';
        } else {
            legenda.textContent = alvo.toLocaleString('pt-BR', {
                dateStyle: 'long',
                timeStyle: 'short'
            });

            const atualizar = () => {
                const restantes = Math.max(
                    0,
                    Math.floor((alvo.getTime() - Date.now()) / 1000)
                );
                const dias = Math.floor(restantes / 86400);
                const horas = Math.floor((restantes % 86400) / 3600);
                const minutos = Math.floor((restantes % 3600) / 60);
                const segundos = restantes % 60;

                valores.dias.textContent = String(dias);
                valores.horas.textContent = pad(horas);
                valores.minutos.textContent = pad(minutos);
                valores.segundos.textContent = pad(segundos);
            };

            el.widgetTimer = setInterval(atualizar, 1000);
            atualizar();
        }

        conteudo.appendChild(legenda);
    } else if (media.widget === 'clima') {
        rotulo.textContent = CONFIG.cidade;
        titulo.textContent = 'Clima agora';
        principal.classList.add('widget-clima-dados');
        principal.innerHTML = '<div class="widget-temperatura">--°</div><div class="widget-clima-extra">Carregando clima</div>';
    } else if (media.widget === 'aniversariantes') {
        rotulo.textContent = 'TV Corporativa';
        titulo.textContent = 'Aniversariantes de hoje';
        principal.classList.add('widget-aniversariantes-dados');
        principal.innerHTML = '<div class="widget-lista-aniversariantes"></div>';
    } else if (media.widget === 'proximos-aniversariantes') {
        rotulo.remove();
        titulo.textContent = 'Próximos aniversariantes';
        principal.classList.add('widget-aniversariantes-dados');
        principal.innerHTML = '<div class="widget-lista-proximos-aniversariantes"></div>';
    } else if (media.widget === 'mensagem') {
        rotulo.remove();
        titulo.textContent = media.tituloWidget || '';
        titulo.hidden = !media.tituloWidget;
        principal.classList.add('widget-mensagem');
        principal.textContent = media.mensagem || '';
    }

    atualizarWidget(el);
    return el;
}

function atualizarWidget(el) {
    if (el.classList.contains('widget-relogio')) {
        const agora = new Date();
        const hora = el.querySelector('.widget-hora');
        const data = el.querySelector('.widget-data');

        hora.textContent = pad(agora.getHours()) + ':' + pad(agora.getMinutes());
        data.textContent = DIAS[agora.getDay()].charAt(0).toUpperCase() +
            DIAS[agora.getDay()].slice(1) + ', ' + agora.getDate() +
            ' de ' + MESES[agora.getMonth()];
    }

    if (el.classList.contains('widget-clima')) {
        const temperatura = el.querySelector('.widget-temperatura');
        const extra = el.querySelector('.widget-clima-extra');

        if (climaAtual) {
            temperatura.textContent = climaAtual.temperatura + '°';
            extra.textContent = 'Máx ' + climaAtual.maxima + '° · Mín ' +
                climaAtual.minima + '° · Vento ' + climaAtual.vento + ' km/h';
        }
    }

    if (el.classList.contains('widget-aniversariantes')) {
        const lista = el.querySelector('.widget-lista-aniversariantes');
        const hoje = new Date();
        const doDia = aniversariantes
            .filter(a => a.mes === hoje.getMonth() + 1 && a.dia === hoje.getDate())
            .sort((a, b) => a.nome.localeCompare(b.nome));

        lista.replaceChildren();

        if (!doDia.length) {
            const vazio = document.createElement('p');
            vazio.className = 'widget-sem-aniversariantes';
            vazio.textContent = 'Nenhum aniversariante hoje';
            lista.appendChild(vazio);
        } else {
            doDia.forEach(aniversariante => {
                const item = document.createElement('div');
                item.className = 'widget-aniversariante';

                const nome = document.createElement('strong');
                nome.textContent = aniversariante.nome;
                item.appendChild(nome);

                if (aniversariante.setor) {
                    const setor = document.createElement('span');
                    setor.textContent = aniversariante.setor;
                    item.appendChild(setor);
                }

                lista.appendChild(item);
            });
        }
    }

    if (el.classList.contains('widget-proximos-aniversariantes')) {
        const lista = el.querySelector('.widget-lista-proximos-aniversariantes');
        const hoje = new Date();
        const inicioHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
        const proximos = aniversariantes
            .map(aniversariante => {
                const data = new Date(
                    hoje.getFullYear(),
                    aniversariante.mes - 1,
                    aniversariante.dia
                );

                if (data < inicioHoje) data.setFullYear(data.getFullYear() + 1);

                return {
                    ...aniversariante,
                    data,
                    dias: Math.round((data - inicioHoje) / 86400000)
                };
            })
            .sort((a, b) => a.dias - b.dias || a.nome.localeCompare(b.nome))
            .slice(0, 5);

        lista.replaceChildren();

        if (!proximos.length) {
            const vazio = document.createElement('p');
            vazio.className = 'widget-sem-aniversariantes';
            vazio.textContent = 'Nenhum aniversariante cadastrado';
            lista.appendChild(vazio);
            return;
        }

        proximos.forEach(aniversariante => {
            const item = document.createElement('div');
            item.className = 'widget-aniversariante widget-proximo-aniversariante';

            const data = document.createElement('span');
            data.className = 'widget-aniversariante-data';
            data.textContent = aniversariante.dias === 0
                ? 'Hoje'
                : aniversariante.dias === 1
                    ? 'Amanhã'
                    : 'Em ' + aniversariante.dias + ' dias';

            const nome = document.createElement('strong');
            nome.textContent = aniversariante.nome;
            item.append(data, nome);

            if (aniversariante.setor) {
                const setor = document.createElement('span');
                setor.textContent = aniversariante.setor;
                item.appendChild(setor);
            }

            lista.appendChild(item);
        });
    }
}

function carregarMedia(media) {
    if (media.tipo === 'widget') {
        return Promise.resolve(criarWidget(media));
    }

    return new Promise((resolve, reject) => {
        const el = document.createElement(
            media.tipo === 'video' ? 'video' : 'img'
        );

        el.className = 'media-item';

        if (media.ajuste === 'cover') {
            el.style.objectFit = 'cover';
        }

        const t = setTimeout(() => {
            reject(new Error('Tempo esgotado: ' + media.url));
        }, CONFIG.timeoutCarregamentoMs);

        const ok = () => {
            clearTimeout(t);
            resolve(el);
        };

        el.onerror = () => {
            clearTimeout(t);
            reject(new Error('Falha ao carregar: ' + media.url));
        };

        if (media.tipo === 'video') {
            el.muted = true;
            el.playsInline = true;
            el.preload = 'auto';
            el.onloadeddata = ok;
        } else {
            el.decoding = 'async';
            el.alt = '';
            el.onload = ok;
        }

        el.src = media.url;
    });
}

function descartar(el) {
    if (!el) return;

    if (el.widgetTimer) clearInterval(el.widgetTimer);

    if (el.tagName === 'VIDEO') {
        el.pause();
        el.removeAttribute('src');
        el.load();
    }

    el.remove();
}

function limparTela() {
    const antigo = elementoAtual;
    elementoAtual = null;

    $('vazio').classList.add('on');

    if (antigo) {
        antigo.classList.remove('active');

        setTimeout(() => {
            descartar(antigo);
        }, CONFIG.transicaoMs + 100);
    }
}

function exibir(el) {
    const antigo = elementoAtual;
    elementoAtual = el;

    $('vazio').classList.remove('on');

    container.appendChild(el);
    void el.offsetWidth;

    if (el.classList.contains('widget-item')) atualizarWidget(el);

    if (el.tagName === 'VIDEO') {
        el.play().catch(err => {
            console.warn('Não foi possível reproduzir o vídeo:', err);
        });
    }

    el.classList.add('active');

    if (antigo) {
        antigo.classList.remove('active');

        setTimeout(() => {
            descartar(antigo);
        }, CONFIG.transicaoMs + 100);
    }
}

async function tocarProximo() {
    clearTimeout(timer);

    const minhaGeracao = ++geracao;
    const validos = listarValidos();
    const idx = proximoIndice(indexAtual, validos);

    if (idx === -1) {
        limparTela();
        indexAtual = -1;

        timer = setTimeout(tocarProximo, 5000);
        return;
    }

    if (
        validos.length === 1 &&
        idx === indexAtual &&
        elementoAtual
    ) {
        timer = setTimeout(tocarProximo, RECHECAGEM_UNICA_MS);
        return;
    }

    const media = playlist[idx];
    let el;

    try {
        el = await carregarMedia(media);
    } catch (err) {
        console.error(err);

        if (minhaGeracao !== geracao) return;

        indexAtual = idx;
        timer = setTimeout(tocarProximo, 3000);
        return;
    }

    if (minhaGeracao !== geracao) {
        descartar(el);
        return;
    }

    indexAtual = idx;
    exibir(el);

    agendarTroca(media, el, validos.length === 1);
}

function agendarTroca(media, el, itemUnico) {
    const duracaoMs = media.duracao > 0
        ? media.duracao * 1000
        : null;

    const passar = () => {
        clearTimeout(timer);
        tocarProximo();
    };

    if (itemUnico) {
        if (media.tipo === 'video') el.loop = true;

        timer = setTimeout(passar, RECHECAGEM_UNICA_MS);
        return;
    }

    if (media.tipo === 'video') {
        el.loop = false;

        if (duracaoMs) {
            timer = setTimeout(passar, duracaoMs);
            return;
        }

        el.onended = () => {
            el.onended = null;
            passar();
        };

        const limite = (
            Number.isFinite(el.duration) && el.duration > 0
                ? el.duration
                : 300
        ) * 1000 + 15000;

        timer = setTimeout(passar, limite);
        return;
    }

    timer = setTimeout(
        passar,
        duracaoMs || CONFIG.duracaoPadraoImagemSeg * 1000
    );
}

function pular() {
    if (iniciada) tocarProximo();
}

function aplicarModoExibicao(modo) {
    const expandido = modo === 'tela-cheia';
    $('tv-display').classList.toggle('modo-expandido', expandido);
    const botao = $('btn-tela-cheia');
    const acao = expandido ? 'Restaurar barra lateral' : 'Expandir mídia';

    botao.setAttribute('aria-pressed', String(expandido));
    botao.setAttribute('aria-label', acao);
    botao.title = acao;
}

function alternarTelaCheia() {
    const expandido = !$('tv-display').classList.contains('modo-expandido');
    aplicarModoExibicao(expandido ? 'tela-cheia' : 'lateral');
}

async function atualizarPlaylist() {
    if (!CONFIG.playlistUrl) return;

    try {
        const resp = await fetch(CONFIG.playlistUrl, {
            cache: 'no-store'
        });

        if (!resp.ok) {
            throw new Error('HTTP ' + resp.status);
        }

        const nova = await resp.json();

        if (!Array.isArray(nova)) {
            throw new Error('A playlist precisa ser uma lista (array)');
        }

        const configuracao = nova.find(item =>
            item && item.tipo === 'configuracao'
        );
        const novoModo = configuracao && configuracao.modoExibicao === 'tela-cheia'
            ? 'tela-cheia'
            : 'lateral';
        const novaPlaylist = nova.filter(item =>
            item && item.tipo !== 'configuracao'
        );

        if (novoModo !== modoExibicaoConfigurado) {
            modoExibicaoConfigurado = novoModo;
            aplicarModoExibicao(novoModo);
        }

        if (JSON.stringify(novaPlaylist) !== JSON.stringify(playlist)) {
            playlist = novaPlaylist;
            indexAtual = -1;

            if (iniciada) tocarProximo();
        }
    } catch (err) {
        console.warn(
            'Não foi possível atualizar a playlist, mantendo a atual:',
            err
        );
    }
}

// =========================================================
// RELÓGIO E DATA
// =========================================================
const MESES = [
    'janeiro', 'fevereiro', 'março', 'abril',
    'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'
];

const DIAS = [
    'domingo', 'segunda-feira', 'terça-feira',
    'quarta-feira', 'quinta-feira', 'sexta-feira',
    'sábado'
];

const pad = n => String(n).padStart(2, '0');

function atualizarRelogio() {
    const d = new Date();

    $('relogio').textContent =
        pad(d.getHours()) + ':' + pad(d.getMinutes());

    const dia = DIAS[d.getDay()];

    $('data').textContent =
        dia.charAt(0).toUpperCase() +
        dia.slice(1) + ', ' +
        d.getDate() + ' de ' +
        MESES[d.getMonth()];

    container.querySelectorAll('.widget-relogio').forEach(atualizarWidget);
}

// =========================================================
// CLIMA — SOMENTE TEMPERATURA E VENTO
// =========================================================
async function atualizarClima() {
    try {
        const url =
            'https://api.open-meteo.com/v1/forecast?latitude=' +
            CONFIG.latitude +
            '&longitude=' + CONFIG.longitude +
            '&current=temperature_2m,wind_speed_10m' +
            '&daily=temperature_2m_max,temperature_2m_min' +
            '&timezone=America%2FSao_Paulo';

        const resp = await fetch(url, {
            cache: 'no-store'
        });

        if (!resp.ok) {
            throw new Error('HTTP ' + resp.status);
        }

        const j = await resp.json();

        climaAtual = {
            temperatura: Math.round(j.current.temperature_2m),
            maxima: Math.round(j.daily.temperature_2m_max[0]),
            minima: Math.round(j.daily.temperature_2m_min[0]),
            vento: Math.round(j.current.wind_speed_10m)
        };

        // Temperatura atual
        $('clima-temp').textContent =
            climaAtual.temperatura + '°';

        // Máxima, mínima e velocidade do vento
        $('clima-extra').innerHTML =
            'Máx ' +
            climaAtual.maxima +
            '° · Mín ' +
            climaAtual.minima +
            '°<br>Vento ' +
            climaAtual.vento +
            ' km/h';

        container.querySelectorAll('.widget-clima').forEach(atualizarWidget);

    } catch (err) {
        console.warn(
            'Clima indisponível, mantendo o último valor:',
            err
        );
    }
}

// =========================================================
// ANIVERSARIANTES — CSV
// Formato: nome;data;setor
// Separadores aceitos: vírgula ou ponto e vírgula
// =========================================================
const CHAVE_CSV = 'tv-aniversariantes';
let aniversariantes = [];

function lerArmazenado() {
    try {
        return localStorage.getItem(CHAVE_CSV) || '';
    } catch (e) {
        return '';
    }
}

function parseCSV(texto) {
    const linhas = texto
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter(l => l.trim());

    if (!linhas.length) return [];

    const sep =
        (linhas[0].match(/;/g) || []).length >=
        (linhas[0].match(/,/g) || []).length
            ? ';'
            : ',';

    const lista = [];

    linhas.forEach(linha => {
        const cels = linha
            .split(sep)
            .map(c => c.trim().replace(/^"|"$/g, ''));

        let dia = 0;
        let mes = 0;
        let iData = -1;

        cels.forEach((c, i) => {
            if (iData !== -1) return;

            let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(c);

            if (m) {
                dia = +m[3];
                mes = +m[2];
                iData = i;
                return;
            }

            m = /^(\d{1,2})[\/-](\d{1,2})(?:[\/-]\d{2,4})?$/.exec(c);

            if (m) {
                dia = +m[1];
                mes = +m[2];
                iData = i;
            }
        });

        if (
            iData === -1 ||
            dia < 1 || dia > 31 ||
            mes < 1 || mes > 12
        ) {
            return;
        }

        const outros = cels.filter((c, i) => i !== iData && c);

        if (!outros.length) return;

        lista.push({
            nome: outros[0],
            setor: outros[1] || '',
            dia,
            mes
        });
    });

    return lista;
}

function renderAniversariantes() {
    const hoje = new Date();
    const mesAtual = hoje.getMonth() + 1;
    const mesesDisponiveis = [
        ...new Set(aniversariantes.map(a => a.mes))
    ];
    const mes = mesesDisponiveis.includes(mesAtual)
        ? mesAtual
        : mesesDisponiveis.sort((a, b) =>
            ((a - mesAtual + 12) % 12) - ((b - mesAtual + 12) % 12)
        )[0] || mesAtual;

    $('aniv-titulo').textContent =
        'Aniversariantes de ' + MESES[mes - 1];

    const lista = $('lista-aniv');

    lista.innerHTML = '';
    lista.scrollTop = 0;

    const doMes = aniversariantes
        .filter(a => a.mes === mes)
        .sort((a, b) =>
            a.dia - b.dia || a.nome.localeCompare(b.nome)
        );

    if (!doMes.length) {
        const p = document.createElement('div');

        p.className = 'vazio-aniv';
        p.textContent = 'Nenhum aniversariante cadastrado.';

        lista.appendChild(p);
        container.querySelectorAll(
            '.widget-aniversariantes, .widget-proximos-aniversariantes'
        ).forEach(atualizarWidget);
        return;
    }

    doMes.forEach(a => {
        const item = document.createElement('div');

        item.className =
            'aniv-item' +
            (a.mes === mesAtual && a.dia === hoje.getDate()
                ? ' hoje'
                : a.mes === mesAtual && a.dia < hoje.getDate()
                    ? ' passou'
                    : '');

        const dia = document.createElement('div');

        dia.className = 'aniv-dia';
        dia.textContent = pad(a.dia);

        const info = document.createElement('div');

        const nome = document.createElement('div');

        nome.className = 'aniv-nome';
        nome.textContent =
            a.nome + (
                a.mes === mesAtual && a.dia === hoje.getDate()
                    ? ' 🎉'
                    : ''
            );

        info.appendChild(nome);

        if (a.setor) {
            const s = document.createElement('div');

            s.className = 'aniv-setor';
            s.textContent = a.setor;

            info.appendChild(s);
        }

        item.appendChild(dia);
        item.appendChild(info);

        lista.appendChild(item);
    });

    container.querySelectorAll(
        '.widget-aniversariantes, .widget-proximos-aniversariantes'
    ).forEach(atualizarWidget);
}

async function carregarAniversariantes() {
    let texto = '';

    if (CONFIG.aniversariantesUrl) {
        try {
            const resp = await fetch(CONFIG.aniversariantesUrl, {
                cache: 'no-store'
            });

            if (!resp.ok) {
                throw new Error('HTTP ' + resp.status);
            }

            texto = await resp.text();

        } catch (err) {
            console.warn(
                'CSV remoto indisponível, usando o último enviado:',
                err
            );
        }
    }

    if (!texto) texto = lerArmazenado();

    aniversariantes = parseCSV(texto);

    renderAniversariantes();
}

// =========================================================
// ENVIO DO CSV
// =========================================================
let rolagem = null;

function iniciarRolagem() {
    const el = $('lista-aniv');

    let pausa = 120;
    let dir = 1;

    clearInterval(rolagem);

    rolagem = setInterval(() => {
        if (el.scrollHeight <= el.clientHeight + 2) return;

        if (pausa > 0) {
            pausa--;
            return;
        }

        el.scrollTop += dir;

        if (
            el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ||
            el.scrollTop <= 0
        ) {
            dir = -dir;
            pausa = 60;
        }
    }, 50);
}

function enviarCSV(arquivo) {
    if (!arquivo) return;

    const leitor = new FileReader();

    leitor.onload = () => {
        let texto;

        try {
            texto = new TextDecoder('utf-8', {
                fatal: true
            }).decode(leitor.result);

        } catch (e) {
            texto = new TextDecoder('windows-1252')
                .decode(leitor.result);
        }

        try {
            localStorage.setItem(CHAVE_CSV, texto);
        } catch (e) {
            console.warn('Não foi possível salvar o CSV:', e);
        }

        aniversariantes = parseCSV(texto);

        renderAniversariantes();
    };

    leitor.readAsArrayBuffer(arquivo);
}

$('btn-csv').addEventListener('click', () => {
    $('arquivo-csv').click();
});

$('arquivo-csv').addEventListener('change', e => {
    enviarCSV(e.target.files[0]);
    e.target.value = '';
});

// =========================================================
// TELA LIGADA / INÍCIO
// =========================================================
async function manterTelaLigada() {
    try {
        if ('wakeLock' in navigator) {
            wakeLock = await navigator.wakeLock.request('screen');
        }
    } catch (err) {
        console.log('Wake Lock indisponível:', err);
    }
}

document.addEventListener('visibilitychange', () => {
    if (
        document.visibilityState === 'visible' &&
        iniciada
    ) {
        manterTelaLigada();
    }
});

function agendarReinicioDiario() {
    if (!CONFIG.reiniciarPaginaAs) return;

    const [h, m] = CONFIG.reiniciarPaginaAs
        .split(':')
        .map(Number);

    const alvo = new Date();

    alvo.setHours(h, m, 0, 0);

    if (alvo <= new Date()) {
        alvo.setDate(alvo.getDate() + 1);
    }

    setTimeout(() => {
        try {
            sessionStorage.setItem('tv-auto', '1');
        } catch (e) {}

        location.reload();
    }, alvo - new Date());
}

function iniciarTV() {
    if (iniciada) return;

    iniciada = true;

    $('start-screen').style.display = 'none';
    $('tv-display').classList.add('on');

    const raiz = document.documentElement;

    if (
        raiz.requestFullscreen &&
        !document.fullscreenElement
    ) {
        raiz.requestFullscreen().catch(() => {});
    }

    manterTelaLigada();
    iniciarRolagem();

    if (CONFIG.playlistUrl) {
        setInterval(
            atualizarPlaylist,
            CONFIG.atualizarPlaylistMin * 60 * 1000
        );
    }

    tocarProximo();
}

$('btn-iniciar').addEventListener('click', iniciarTV);
$('btn-pular').addEventListener('click', pular);
$('btn-tela-cheia').addEventListener('click', alternarTelaCheia);

document.addEventListener('keydown', e => {
    if (!iniciada) {
        if (e.key === 'Enter' || e.key === ' ') {
            iniciarTV();
        }

        return;
    }

    if (
        e.key === 'ArrowRight' ||
        e.key === 'MediaTrackNext' ||
        e.key === 'MediaFastForward' ||
        e.keyCode === 417
    ) {
        pular();
    }

    if (e.key === 'u' || e.key === 'U') {
        $('arquivo-csv').click();
    }
});

// =========================================================
// INICIALIZAÇÃO
// =========================================================
(async function boot() {
    $('clima-titulo').textContent =
        'Clima · ' + CONFIG.cidade;

    atualizarRelogio();

    setInterval(atualizarRelogio, 1000);

    atualizarClima();

    setInterval(
        atualizarClima,
        CONFIG.atualizarClimaMin * 60 * 1000
    );

    carregarAniversariantes();

    setInterval(
        carregarAniversariantes,
        CONFIG.atualizarAnivMin * 60 * 1000
    );

    await atualizarPlaylist();

    let auto = new URLSearchParams(location.search).has('auto');

    try {
        if (sessionStorage.getItem('tv-auto')) {
            auto = true;
        }
    } catch (e) {}

    if (auto) iniciarTV();

    console.log('Playlist carregada:', playlist.length, 'itens');
    console.table(playlist);
})();
