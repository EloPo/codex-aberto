// Codex Aberto — aplicação do navegador (JavaScript puro, sem build).
import { CONFIG } from './config.js';
import { OPENALEX, CAMPOS, BUSCA_POR_AREA, urlDestaques, obraParaItem, escolherDestaques } from './openalex.js';

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const el = (tag, attrs = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false && f !== '') n.append(f.nodeType ? f : String(f));
  return n;
};
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const numero = (n) => n.toLocaleString('pt-BR');
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;

// ---------------------------------------------------------------- Estado
const estado = {
  itens: [],
  areas: [],
  origens: [],
  filtro: { q: '', area: '', ramo: '', idioma: '', formatos: [], semCadastro: false, ordem: 'titulo' },
  visiveis: CONFIG.fichasPorPagina,
  resultado: [],
};

// Minha estante (localStorage é só conveniência: tudo funciona sem ele)
const estante = {
  chave: 'codex-aberto:estante',
  ler() { try { return JSON.parse(localStorage.getItem(this.chave)) || {}; } catch { return {}; } },
  gravar(d) { try { localStorage.setItem(this.chave, JSON.stringify(d)); } catch { /* sem armazenamento */ } },
  tem(id) { return id in this.ler(); },
  alternar(item) {
    const d = this.ler();
    if (d[item.id]) delete d[item.id]; else d[item.id] = item;
    this.gravar(d);
    atualizarContador();
    return !!d[item.id];
  },
};

// ---------------------------------------------------------------- Utilidades de catálogo
const areaPorId = (id) => estado.areas.find((a) => a.id === id);
const urlDeArquivo = (url, ext = 'pdf|epub') => new RegExp(`\\.(${ext})($|[?#])`, 'i').test(url || '');
const podeIncorporar = (url) => url.startsWith('https://') && urlDeArquivo(url, 'pdf');

function cutter(item) {
  const base = (item.autores?.[0] || item.titulo || '').trim();
  const sobrenome = base.includes(',') ? base.split(',')[0] : base.split(/\s+/).filter((p) => p.length > 2).pop() || base;
  const letras = normalizar(sobrenome).replace(/[^a-z]/g, '').slice(0, 3).toUpperCase();
  return letras || normalizar(item.titulo).replace(/[^a-z]/g, '').slice(0, 3).toUpperCase() || '—';
}
const numeroChamada = (item) => `${areaPorId(item.area)?.cdd || '000'} ${cutter(item)}`;

// Nome curto da área, para abas e capas
const NOMES_CURTOS = {
  'ia-dados': 'IA & Dados', seguranca: 'Segurança', fronteiras: 'Quântica & Blockchain',
  'bancos-de-dados': 'Bancos de Dados', 'nuvem-devops': 'Nuvem & DevOps', redes: 'Redes',
  'web-mobile': 'Web & Mobile', 'jogos-graficos': 'Jogos & Gráficos', 'hardware-iot': 'Hardware & IoT',
  sistemas: 'Sistemas', 'engenharia-software': 'Eng. de Software', fundamentos: 'Fundamentos', programacao: 'Programação',
};
const nomeCurto = (area) => (area ? NOMES_CURTOS[area.id] || area.nome.split(/[:&]/)[0].trim() : '');

// ---------------------------------------------------------------- Capas geradas
// Cada obra ganha uma capa tipográfica estável: a cor e o modelo saem de um hash do id.
const PALETA = [
  ['#7b1e2b', '#fff'], ['#5f8fc2', '#fff'], ['#1c1c1c', '#fff'], ['#e2a72a', '#171717'],
  ['#5c4f78', '#fff'], ['#2f5d50', '#fff'], ['#b5532f', '#fff'], ['#243b55', '#fff'],
  ['#c9c3b6', '#171717'], ['#8c6d3f', '#fff'], ['#3f6e8c', '#fff'], ['#a33b5b', '#fff'],
];
const MODELOS = ['faixa', 'bloco', 'moldura', 'circulo'];

function hash(texto) {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const corDe = (item) => PALETA[hash(String(item.id)) % PALETA.length];

function capa(item, { artigo = false } = {}) {
  const h = hash(String(item.id));
  const [fundo, tinta] = PALETA[h % PALETA.length];
  const modelo = artigo ? 'artigo' : MODELOS[(h >>> 8) % MODELOS.length];
  const area = areaPorId(item.area);
  const tamanho = item.titulo.length > 70 ? 'capa__titulo--longo' : item.titulo.length < 22 ? 'capa__titulo--curto' : '';
  const topo = artigo
    ? [rotuloTipo(item.tipo || 'article'), item.ano].filter(Boolean).join(' · ')
    : [area?.cdd, nomeCurto(area)].filter(Boolean).join(' · ');
  const autores = item.autores?.length ? (artigo ? item.autores.slice(0, 3).join(', ') : item.autores[0]) : '';
  return el('span', { class: `capa capa--${modelo}`, style: `--capa-fundo:${fundo};--capa-tinta:${tinta}`, 'aria-hidden': 'true' },
    el('span', { class: 'capa__topo' }, topo),
    el('span', { class: `capa__titulo ${tamanho}`, lang: item.idioma === 'Inglês' ? 'en' : undefined }, item.titulo),
    el('span', { class: 'capa__autor' }, autores),
    el('span', { class: 'capa__selo' }, artigo ? 'Acesso aberto' : 'Codex Aberto'),
  );
}

// ---------------------------------------------------------------- Rotas (hash)
function lerRota() {
  const [caminho, busca = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(busca);
  return { vista: caminho || 'acervo', p };
}

function escreverFiltroNaUrl() {
  const f = estado.filtro;
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.area) p.set('area', f.area);
  if (f.ramo) p.set('ramo', f.ramo);
  if (f.idioma) p.set('idioma', f.idioma);
  if (f.formatos.length) p.set('formato', f.formatos.join(','));
  if (f.semCadastro) p.set('livre', '1');
  if (f.ordem !== 'titulo') p.set('ordem', f.ordem);
  const novo = `#/acervo${p.toString() ? '?' + p : ''}`;
  if (location.hash !== novo) history.replaceState(null, '', novo);
}

function aplicarRota() {
  const { vista, p } = lerRota();
  const valida = ['acervo', 'artigos', 'estante', 'sobre'].includes(vista) ? vista : 'acervo';
  document.querySelectorAll('.vista').forEach((v) => { v.hidden = v.dataset.vista !== valida; });
  document.querySelectorAll('[data-rota]').forEach((a) => {
    if (a.dataset.rota === valida) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (valida === 'acervo') {
    Object.assign(estado.filtro, {
      q: p.get('q') || '',
      area: p.get('area') || '',
      ramo: p.get('ramo') || '',
      idioma: p.get('idioma') || '',
      formatos: (p.get('formato') || '').split(',').filter(Boolean),
      semCadastro: p.get('livre') === '1',
      ordem: p.get('ordem') || 'titulo',
    });
    $('#busca').value = estado.filtro.q;
    renderizarAcervo(true);
  }
  if (valida === 'estante') renderizarEstante();
  if (valida === 'artigos' && estado.areas.length) {
    $('#a-busca').value = p.get('q') || '';
    artigos.area = areaPorId(p.get('area')) ? p.get('area') : '';
    document.querySelectorAll('#a-areas .aba').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.area === artigos.area)));
    if ($('#a-busca').value) pesquisarArtigos(true); else renderizarDestaques();
  }
}

// Muda o filtro, grava na URL e redesenha
function mudarFiltro(mudancas, { rolar = false } = {}) {
  Object.assign(estado.filtro, mudancas);
  escreverFiltroNaUrl();
  renderizarAcervo(true);
  if (rolar) $('#areas').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------- Arara (destaques que giram)
function montarArara() {
  // Na arara só entram títulos curtos em alfabeto latino: a lombada precisa ser legível.
  const latinos = /^(Português|Inglês|Espanhol|Francês|Italiano|Alemão)/;
  const comCapaBoa = (i) => i.titulo.length <= 64 && i.autores?.length && latinos.test(i.idioma)
    && /^[\p{Script=Latin}\d]/u.test(i.titulo) && !/[^\p{Script=Latin}\p{N}\p{P}\p{Z}\p{S}]/u.test(i.titulo);
  const embaralhar = (lista) => {
    for (let i = lista.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [lista[i], lista[j]] = [lista[j], lista[i]]; }
    return lista;
  };
  const doArea = (id) => {
    const todos = estado.itens.filter((i) => i.area === id && comCapaBoa(i));
    const pt = todos.filter((i) => i.idioma.startsWith('Português'));
    return embaralhar(pt.length >= 3 && Math.random() < .5 ? pt : todos);
  };

  // Um tema por visita: um de cada área ou uma área inteira. Nunca o mesmo tema duas vezes seguidas.
  const comLivros = estado.areas.filter((a) => a.total >= 8);
  let ultimo = null;
  try { ultimo = localStorage.getItem('codex-aberto:arara'); } catch { /* sem armazenamento */ }
  const temas = ['todas', ...comLivros.map((a) => a.id)].filter((t) => t !== ultimo);
  const tema = Math.random() < .45 ? 'todas' : temas[Math.floor(Math.random() * temas.length)];
  try { localStorage.setItem('codex-aberto:arara', tema); } catch { /* sem armazenamento */ }

  const livros = tema === 'todas'
    ? embaralhar(comLivros.map((a) => doArea(a.id)[0]).filter(Boolean)).slice(0, 9)
    : doArea(tema).slice(0, 9);
  $('#arara-rotulo').textContent = tema === 'todas' ? 'Um de cada área' : `Estante · ${areaPorId(tema).nome}`;

  const varao = $('#arara-livros');
  varao.replaceChildren(...livros.map((item) => {
    const [fundo, tinta] = corDe(item);
    const urlLeitura = item.pdf || item.url;
    return el('a', {
      class: 'pendurado', href: item.url, target: '_blank', rel: 'noopener',
      style: `--capa-fundo:${fundo};--capa-tinta:${tinta}`,
      'aria-label': `${item.titulo} — ler`,
      onclick: (e) => { if (podeIncorporar(urlLeitura)) { e.preventDefault(); abrirLeitor(item); } },
      onpointerenter: (e) => { if (e.pointerType === 'mouse') ativarNaArara(e.currentTarget, item); },
      onfocus: (e) => ativarNaArara(e.currentTarget, item),
    },
    el('span', { class: 'livro-3d' },
      el('span', { class: 'face face--frente' }, capa(item)),
      el('span', { class: 'face face--lombada', 'aria-hidden': 'true' }, el('span', {}, item.titulo))));
  }));
  livros.forEach((item, i) => { varao.children[i]._item = item; });

  // Deslizar o dedo vira o livro que está embaixo dele; um toque simples ainda abre a obra.
  const arara = $('#arara');
  const deslizar = (e) => {
    if (e.pointerType === 'mouse') return;
    const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('.pendurado');
    if (alvo) ativarNaArara(alvo, alvo._item);
  };
  arara.addEventListener('pointerdown', deslizar);
  arara.addEventListener('pointermove', deslizar);

  const meio = varao.children[Math.floor(livros.length / 2)];
  if (meio) ativarNaArara(meio, meio._item);
}

function ativarNaArara(no, item) {
  if (no.classList.contains('ativo')) return;
  document.querySelectorAll('.pendurado').forEach((p) => p.classList.toggle('ativo', p === no));
  const area = areaPorId(item.area);
  $('#t-destaque').textContent = item.titulo;
  $('#destaque-meta').textContent = [item.autores?.slice(0, 2).join(', '), area?.nome, item.idioma].filter(Boolean).join(' · ');
  const ler = $('#destaque-ler');
  ler.href = item.url;
  ler.textContent = (item.pdf || urlDeArquivo(item.url, 'pdf')) ? 'Abrir PDF ↗' : 'Ler online ↗';
  ler.onclick = (e) => { if (podeIncorporar(item.pdf || item.url)) { e.preventDefault(); abrirLeitor(item); } };
  const verArea = $('#destaque-area');
  verArea.textContent = `Ver ${nomeCurto(area) || 'a área'}`;
  verArea.onclick = () => mudarFiltro({ q: '', area: item.area, ramo: '' }, { rolar: true });
}

// ---------------------------------------------------------------- Abas de área
function renderizarAbas() {
  const abas = $('#abas-areas');
  const aba = (id, nome, total) => el('button', {
    class: 'aba', type: 'button', 'data-area': id, title: id ? areaPorId(id)?.descricao : 'Todo o acervo',
    'aria-pressed': String(estado.filtro.area === id),
    onclick: () => mudarFiltro({ area: id, ramo: '' }),
  }, nome, el('small', {}, numero(total)));
  abas.replaceChildren(
    aba('', 'Todas', estado.itens.length),
    ...estado.areas.filter((a) => a.total).map((a) => aba(a.id, nomeCurto(a), a.total)),
  );
  recolherNoCelular(abas, $('#mais-areas'));
}

// Em telas estreitas, mostra as primeiras áreas e um botão para abrir as demais
function recolherNoCelular(caixa, mais) {
  const ocultas = caixa.children.length - 6;
  caixa.classList.add('recolhida');
  mais.hidden = ocultas <= 0;
  mais.textContent = `Ver todas as áreas (+${ocultas})`;
  mais.onclick = () => {
    const aberta = caixa.classList.toggle('recolhida') === false;
    mais.setAttribute('aria-expanded', String(aberta));
    mais.textContent = aberta ? 'Mostrar menos áreas' : `Ver todas as áreas (+${ocultas})`;
  };
}

function renderizarRamos() {
  const campo = $('#campo-ramo');
  const sel = $('#filtro-ramo');
  const area = areaPorId(estado.filtro.area);
  campo.hidden = !area;
  if (!area) return;
  // Contagens respeitando idioma/formato/busca, para que a lista reflita o que existe
  const base = filtrar({ ...estado.filtro, ramo: '' });
  const contagem = new Map();
  for (const i of base) contagem.set(i.ramo, (contagem.get(i.ramo) || 0) + 1);
  const ramos = [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  sel.replaceChildren(
    el('option', { value: '' }, `Todas (${numero(base.length)})`),
    ...ramos.map(([nome, total]) => el('option', { value: nome }, `${nome} (${numero(total)})`)),
  );
  sel.value = estado.filtro.ramo;
}

function prepararFiltrosFixos() {
  const idiomas = new Map();
  const formatos = new Map();
  for (const i of estado.itens) {
    idiomas.set(i.idioma, (idiomas.get(i.idioma) || 0) + 1);
    for (const f of i.formatos || []) formatos.set(f, (formatos.get(f) || 0) + 1);
  }
  const sel = $('#filtro-idioma');
  for (const [nome, total] of [...idiomas.entries()].sort((a, b) => b[1] - a[1])) {
    sel.append(el('option', { value: nome }, `${nome} (${numero(total)})`));
  }
  sel.addEventListener('change', () => mudarFiltro({ idioma: sel.value }));
  $('#filtro-ramo').addEventListener('change', (e) => mudarFiltro({ ramo: e.target.value }));

  const chips = $('#filtro-formato');
  for (const [f] of [...formatos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    chips.append(el('button', {
      class: 'chip', type: 'button', 'data-formato': f, 'aria-pressed': 'false',
      onclick: () => {
        const lista = estado.filtro.formatos;
        mudarFiltro({ formatos: lista.includes(f) ? lista.filter((x) => x !== f) : [...lista, f] });
      },
    }, f));
  }
  $('#filtro-cadastro').addEventListener('change', (e) => mudarFiltro({ semCadastro: e.target.checked }));
  $('#ordem').addEventListener('change', (e) => mudarFiltro({ ordem: e.target.value }));
}

// ---------------------------------------------------------------- Filtragem
function filtrar(f) {
  const termos = normalizar(f.q).split(/\s+/).filter(Boolean);
  return estado.itens.filter((i) => {
    if (f.area && i.area !== f.area) return false;
    if (f.ramo && i.ramo !== f.ramo) return false;
    if (f.idioma && i.idioma !== f.idioma) return false;
    if (f.formatos.length && !f.formatos.some((x) => i.formatos?.includes(x))) return false;
    if (f.semCadastro && i.requerCadastro) return false;
    if (termos.length && !termos.every((t) => i._busca.includes(t))) return false;
    return true;
  });
}

function ordenar(lista, ordem) {
  const cmp = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
  const copia = [...lista];
  if (ordem === 'autor') copia.sort((a, b) => cmp(a.autores?.[0] || '~', b.autores?.[0] || '~'));
  else if (ordem === 'pdf') copia.sort((a, b) => (urlDeArquivo(b.url, 'pdf') - urlDeArquivo(a.url, 'pdf')) || cmp(a.titulo, b.titulo));
  else if (ordem === 'area') copia.sort((a, b) => cmp(numeroChamada(a), numeroChamada(b)));
  return copia; // 'titulo' já vem ordenado do coletor
}

const semFiltros = (f) => !f.q && !f.area && !f.ramo && !f.idioma && !f.formatos.length && !f.semCadastro && f.ordem === 'titulo';

// ---------------------------------------------------------------- Fichas
function ficha(item, { artigo = false } = {}) {
  const area = areaPorId(item.area);
  const ehPdf = item.formatos?.includes('PDF') || !!item.pdf;
  const arquivoDireto = urlDeArquivo(item.url) || item.pdf;
  const urlLeitura = item.pdf || item.url;
  const noLeitor = ehPdf && podeIncorporar(urlLeitura);
  const abrir = (e) => { if (noLeitor) { e.preventDefault(); abrirLeitor(item); } };

  const guardar = el('button', {
    class: 'guardar', type: 'button', 'aria-pressed': String(estante.tem(item.id)),
    'aria-label': `Guardar “${item.titulo}” na minha estante`, title: 'Guardar na minha estante',
    onclick: (e) => {
      const b = e.currentTarget;
      const guardado = estante.alternar(limparParaEstante(item));
      b.setAttribute('aria-pressed', String(guardado));
      if (!guardado && lerRota().vista === 'estante') renderizarEstante();
    },
  });
  guardar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#marcador"/></svg>';

  const dados = el('p', { class: 'livro__dados' },
    (item.formatos || []).slice(0, 3).map((f) => el('span', { class: 'etiqueta' }, f)),
    el('span', { class: 'etiqueta' }, item.idioma),
    item.ano && el('span', { class: 'etiqueta' }, item.ano),
    item.tipo && item.tipo !== 'livro' && !artigo && el('span', { class: 'etiqueta' }, rotuloTipo(item.tipo)),
    item.citacoes ? el('span', { class: 'etiqueta' }, plural(item.citacoes, 'citação', 'citações')) : null,
    item.requerCadastro && el('span', { class: 'etiqueta etiqueta--aviso', title: (item.notas || []).join('; ') }, 'Pede cadastro'),
  );

  const extras = [];
  if (arquivoDireto) extras.push(el('a', { class: 'botao botao--vazado', href: urlLeitura, target: '_blank', rel: 'noopener', download: '' }, 'Baixar'));
  if (artigo && item.doi) extras.push(el('a', { class: 'botao botao--vazado', href: item.doi, target: '_blank', rel: 'noopener' }, 'DOI'));

  return el('li', { class: 'livro' },
    el('a', { class: 'livro__capa', href: item.url, target: '_blank', rel: 'noopener', tabindex: '-1', 'aria-hidden': 'true', onclick: abrir }, capa(item, { artigo })),
    guardar,
    el('div', { class: 'livro__corpo' },
      el('p', { class: 'livro__chamada' }, [numeroChamada(item), item.ramo || area?.nome].filter(Boolean).join(' · ')),
      el('h3', { class: 'livro__titulo' }, el('a', { href: item.url, target: '_blank', rel: 'noopener', onclick: abrir }, item.titulo)),
      item.autores?.length ? el('p', { class: 'livro__autor' }, item.autores.slice(0, 3).join(', ') + (item.tradutor ? `; trad. ${item.tradutor}` : '')) : null,
      artigo && item.resumo ? el('p', { class: 'livro__resumo' }, item.resumo) : null,
      dados,
      el('div', { class: `livro__acoes ${extras.length > 1 ? 'livro__acoes--tres' : ''}` },
        el('a', { class: 'botao botao--cheio', href: item.url, target: '_blank', rel: 'noopener', onclick: abrir },
          noLeitor ? 'Ler online' : ehPdf ? 'Abrir PDF ↗' : 'Ler online ↗'),
        extras),
    ),
  );
}

const rotuloTipo = (t) => ({ dossie: 'Dossiê', report: 'Dossiê', article: 'Artigo', dissertation: 'Tese', 'book-chapter': 'Capítulo', book: 'Livro acadêmico', preprint: 'Preprint', review: 'Revisão' }[t] || t);
const limparParaEstante = (i) => { const { _busca, ...resto } = i; return resto; };

const cabecaSecao = (sobre, titulo, total, texto) => el('div', { class: 'secao__cabeca' },
  sobre ? el('p', { class: 'sobretitulo' }, sobre) : null,
  el('h2', {}, titulo),
  el('span', { class: 'secao__total' }, total),
  texto ? el('p', {}, texto) : null);

// Sem filtros: uma prateleira por área com cinco obras e um convite para ver todas.
function renderizarVisaoGeral() {
  const caixa = $('#estantes');
  const frag = document.createDocumentFragment();
  for (const a of estado.areas.filter((x) => x.total)) {
    const doArea = estado.itens.filter((i) => i.area === a.id && /^[\p{L}\d]/u.test(i.titulo) && i.autores?.length);
    const passo = Math.max(1, Math.floor(doArea.length / 6));
    const amostra = [0, 1, 2, 3, 4, 5].map((k) => doArea[k * passo]).filter(Boolean);
    const prateleira = el('ol', { class: 'prateleira prateleira--amostra' });
    for (const i of amostra) prateleira.append(ficha(i));
    frag.append(el('section', { class: 'secao', id: `area-${a.id}` },
      cabecaSecao(a.cdd, a.nome, plural(a.total, 'obra', 'obras'), a.descricao),
      prateleira,
      el('div', { class: 'secao__rodape' },
        el('button', { class: 'botao botao--vazado', type: 'button', onclick: () => mudarFiltro({ area: a.id, ramo: '' }, { rolar: true }) },
          `Ver ${plural(a.total, 'obra', 'obras')} →`),
        el('a', { class: 'link-texto', href: `#/artigos?area=${a.id}` }, `Artigos de ${nomeCurto(a)}`))));
  }
  caixa.replaceChildren(frag);
}

function renderizarAcervo(reiniciar = false) {
  if (!estado.itens.length) return;
  if (reiniciar) estado.visiveis = CONFIG.fichasPorPagina;
  const f = estado.filtro;
  estado.resultado = ordenar(filtrar(f), f.ordem);

  document.querySelectorAll('.aba').forEach((g) => g.setAttribute('aria-pressed', String(g.dataset.area === f.area)));
  document.querySelectorAll('#filtro-formato .chip').forEach((c) => c.setAttribute('aria-pressed', String(f.formatos.includes(c.dataset.formato))));
  $('#filtro-idioma').value = f.idioma;
  $('#filtro-cadastro').checked = f.semCadastro;
  $('#ordem').value = f.ordem;
  renderizarRamos();
  renderizarFiltrosAtivos();
  const nRefino = [f.ramo, f.idioma, f.semCadastro, f.ordem !== 'titulo'].filter(Boolean).length + f.formatos.length;
  $('#n-filtros').hidden = !nRefino;
  $('#n-filtros').textContent = nRefino;

  const total = estado.resultado.length;
  $('#resultado').replaceChildren(el('strong', {}, numero(total)), total === 1 ? ' encontrada' : ' encontradas');

  const mais = $('#mais');
  if (semFiltros(f)) {
    renderizarVisaoGeral();
    mais.hidden = true;
    return;
  }

  const area = areaPorId(f.area);
  const titulo = f.ramo || area?.nome || (f.q ? `“${f.q}”` : 'Todo o acervo');
  const sobre = f.ramo ? `${area?.cdd} · ${area?.nome}` : area ? area.cdd : 'Resultado da consulta';
  const lista = el('ol', { class: 'prateleira', id: 'fichas' });
  if (!total) {
    lista.append(el('li', { class: 'vazio' }, el('strong', {}, 'Nenhuma obra com esses critérios'),
      'Tente remover um filtro, buscar por outro termo ou consultar os artigos e dossiês.'));
  } else {
    for (const i of estado.resultado.slice(0, estado.visiveis)) lista.append(ficha(i));
  }
  $('#estantes').replaceChildren(el('section', { class: 'secao' },
    cabecaSecao(sobre, titulo, plural(total, 'obra', 'obras'), f.ramo ? '' : area?.descricao),
    area ? el('p', { class: 'convite' }, el('a', { class: 'link-texto', href: `#/artigos?area=${area.id}` }, `Ler os artigos mais citados de ${nomeCurto(area)} →`)) : null,
    lista));
  mais.hidden = total <= estado.visiveis;
  mais.textContent = `Mostrar mais obras (${numero(Math.max(0, total - estado.visiveis))} restantes)`;
}

function renderizarFiltrosAtivos() {
  const f = estado.filtro;
  const caixa = $('#filtros-ativos');
  caixa.replaceChildren();
  const chip = (texto, limpar) => el('button', { type: 'button', 'aria-label': `Remover filtro ${texto}`, onclick: () => { limpar(); escreverFiltroNaUrl(); renderizarAcervo(true); } }, texto);
  if (f.q) caixa.append(chip(`“${f.q}”`, () => { f.q = ''; $('#busca').value = ''; }));
  if (f.area) caixa.append(chip(nomeCurto(areaPorId(f.area)) || f.area, () => { f.area = ''; f.ramo = ''; }));
  if (f.ramo) caixa.append(chip(f.ramo, () => { f.ramo = ''; }));
  if (f.idioma) caixa.append(chip(f.idioma, () => { f.idioma = ''; }));
  for (const fmt of f.formatos) caixa.append(chip(fmt, () => { f.formatos = f.formatos.filter((x) => x !== fmt); }));
  if (f.semCadastro) caixa.append(chip('Sem cadastro', () => { f.semCadastro = false; }));
  if (f.ordem !== 'titulo') caixa.append(chip(`Ordem: ${$('#ordem').selectedOptions[0]?.textContent}`, () => { f.ordem = 'titulo'; }));
}

function renderizarEstante() {
  const itens = Object.values(estante.ler());
  const lista = $('#fichas-estante');
  lista.replaceChildren();
  if (!itens.length) {
    lista.append(el('li', { class: 'vazio' }, el('strong', {}, 'Sua estante está vazia'),
      'Toque no marcador de qualquer obra do acervo ou dos artigos para guardá-la aqui.'));
    return;
  }
  for (const i of itens) lista.append(ficha(i, { artigo: !!i.doi }));
}

function atualizarContador() {
  const n = Object.keys(estante.ler()).length;
  const c = $('#contador-estante');
  c.hidden = !n;
  c.textContent = n;
}

// ---------------------------------------------------------------- Leitor
const leitor = $('#leitor');
function abrirLeitor(item) {
  const url = item.pdf || item.url;
  $('#leitor-chamada').textContent = [numeroChamada(item), item.ramo].filter(Boolean).join(' · ');
  $('#leitor-titulo').textContent = item.titulo;
  $('#leitor-baixar').href = url;
  $('#leitor-origem').href = item.url;
  $('#leitor-quadro').src = url;
  if (typeof leitor.showModal === 'function') leitor.showModal(); else window.open(url, '_blank', 'noopener');
}
function fecharLeitor() { leitor.close(); }
leitor.addEventListener('close', () => { $('#leitor-quadro').src = 'about:blank'; });
$('#leitor-fechar').addEventListener('click', fecharLeitor);
leitor.addEventListener('click', (e) => { if (e.target === leitor) fecharLeitor(); });

// ---------------------------------------------------------------- Hemeroteca (OpenAlex)
// Sem termo de busca, a página mostra os artigos mais citados de cada área (destaques).
// Com termo, faz a consulta ao vivo, opcionalmente restrita à área escolhida.
const artigos = { pagina: 1, total: 0, carregando: false, semFiltroDeCampo: false, area: '', semConexao: false };
const opcoesOpenAlex = () => ({ mailto: CONFIG.openalex.mailto, apiKey: CONFIG.openalex.apiKey, idioma: $('#a-idioma').value });

function montarUrlOpenAlex() {
  const tipo = $('#a-tipo').value;
  const campo = $('#a-campo').value;
  const idioma = $('#a-idioma').value;
  const termo = $('#a-busca').value.trim();
  const daArea = BUSCA_POR_AREA[artigos.area];
  const filtros = ['open_access.is_oa:true', `type:${tipo}`];
  if (campo && !artigos.semFiltroDeCampo) filtros.push(`primary_topic.field.id:${campo}`);
  if (idioma) filtros.push(`language:${idioma}`);
  const p = new URLSearchParams({
    search: termo && daArea ? `(${termo}) AND (${daArea})` : termo || daArea,
    filter: filtros.join(','),
    sort: $('#a-ordem').value,
    per_page: String(CONFIG.openalex.porPagina),
    page: String(artigos.pagina),
    select: CAMPOS,
  });
  if (CONFIG.openalex.mailto) p.set('mailto', CONFIG.openalex.mailto);
  if (CONFIG.openalex.apiKey) p.set('api_key', CONFIG.openalex.apiKey);
  return `${OPENALEX}?${p}`;
}

const mensagemDeErro = (e) => (e instanceof TypeError
  ? 'Sem conexão com o OpenAlex. Verifique sua internet e tente de novo.'
  : e.message);

function escreverRotaArtigos() {
  const p = new URLSearchParams();
  const termo = $('#a-busca').value.trim();
  if (termo) p.set('q', termo);
  if (artigos.area) p.set('area', artigos.area);
  const novo = `#/artigos${p.toString() ? '?' + p : ''}`;
  if (location.hash !== novo) history.replaceState(null, '', novo);
}

function renderizarAreasArtigos() {
  const caixa = $('#a-areas');
  const botao = (id, nome) => el('button', {
    class: 'aba', type: 'button', 'data-area': id, 'aria-pressed': String(artigos.area === id),
    onclick: () => escolherAreaArtigos(id),
  }, nome);
  caixa.replaceChildren(botao('', 'Todas'), ...estado.areas.filter((a) => a.total).map((a) => botao(a.id, nomeCurto(a))));
  recolherNoCelular(caixa, $('#a-mais-areas'));
}

function escolherAreaArtigos(id) {
  artigos.area = id;
  document.querySelectorAll('#a-areas .aba').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.area === id)));
  escreverRotaArtigos();
  if ($('#a-busca').value.trim()) pesquisarArtigos(true); else renderizarDestaques();
}

function renderizarFiltrosArtigos() {
  const caixa = $('#a-filtros-ativos');
  caixa.replaceChildren();
  const termo = $('#a-busca').value.trim();
  const chip = (texto, limpar) => el('button', { type: 'button', 'aria-label': `Remover filtro ${texto}`, onclick: limpar }, texto);
  if (termo) caixa.append(chip(`“${termo}”`, () => { $('#a-busca').value = ''; escreverRotaArtigos(); renderizarDestaques(); }));
  if (artigos.area) caixa.append(chip(nomeCurto(areaPorId(artigos.area)), () => escolherAreaArtigos('')));
}

// Destaques: primeiro o arquivo gerado pelo coletor; se ele faltar, consulta ao vivo (com cache na sessão).
let arquivoDestaques;
async function lerArquivoDestaques() {
  if (arquivoDestaques !== undefined) return arquivoDestaques;
  try {
    const r = await fetch(CONFIG.artigos);
    arquivoDestaques = r.ok ? await r.json() : null;
  } catch { arquivoDestaques = null; }
  return arquivoDestaques;
}

async function obterDestaques(areaId) {
  const arquivo = await lerArquivoDestaques();
  const doArquivo = arquivo?.areas?.[areaId];
  if (doArquivo?.length && !$('#a-idioma').value) return doArquivo;

  const chave = `codex-aberto:destaques:${areaId}:${$('#a-idioma').value}`;
  try { const salvo = JSON.parse(sessionStorage.getItem(chave)); if (salvo) return salvo; } catch { /* sem armazenamento */ }
  if (artigos.semConexao) throw new TypeError('sem conexão');
  let resp;
  try {
    resp = await fetch(urlDestaques(areaId, opcoesOpenAlex()));
    if (resp.status === 400) resp = await fetch(urlDestaques(areaId, { ...opcoesOpenAlex(), semCampo: true }));
  } catch (e) { artigos.semConexao = true; throw e; }
  if (resp.status === 429) throw new Error('O OpenAlex limitou as consultas por agora. Aguarde um minuto e tente de novo.');
  if (!resp.ok) throw new Error(`O OpenAlex respondeu com erro ${resp.status}.`);
  const itens = escolherDestaques(((await resp.json()).results || []).map((w) => obraParaItem(w, areaId)), 12);
  try { sessionStorage.setItem(chave, JSON.stringify(itens)); } catch { /* sem armazenamento */ }
  return itens;
}

let observadorDestaques;
function renderizarDestaques() {
  if (!estado.areas.length) return;
  observadorDestaques?.disconnect();
  artigos.semConexao = false;
  $('#a-fichas').replaceChildren();
  $('#a-resultado').replaceChildren();
  $('#a-mais').hidden = true;
  renderizarFiltrosArtigos();

  const caixa = $('#a-destaques');
  caixa.hidden = false;
  const umaArea = !!artigos.area;
  const areas = umaArea ? [areaPorId(artigos.area)] : estado.areas.filter((a) => a.total);
  const quantos = umaArea ? 10 : 5;

  const carregar = async (secao) => {
    const { area, lista } = secao._destaque;
    try {
      const itens = await obterDestaques(area.id);
      lista.replaceChildren(...(itens.length
        ? itens.slice(0, quantos).map((i) => ficha(i, { artigo: true }))
        : [el('li', { class: 'vazio' }, el('strong', {}, 'Nenhum artigo em destaque nesta área'), 'Use a busca acima com um termo mais específico.')]));
    } catch (e) {
      if (e instanceof TypeError) { // sem acesso ao OpenAlex: um aviso só, no lugar de um erro por prateleira
        observadorDestaques?.disconnect();
        caixa.replaceChildren(el('p', { class: 'vazio' }, el('strong', {}, 'Os artigos em destaque não puderam ser carregados'), mensagemDeErro(e)));
        return;
      }
      lista.replaceChildren(el('li', { class: 'vazio' }, el('strong', {}, 'A consulta não foi concluída'), mensagemDeErro(e)));
    }
  };

  const secoes = areas.map((a) => {
    const lista = el('ol', { class: 'prateleira' }, el('li', { class: 'carregando' }, 'Buscando artigos…'));
    const secao = el('section', { class: 'secao' },
      cabecaSecao(a.cdd, a.nome, 'Acesso aberto · mais citados desde 2018', umaArea ? a.descricao : ''),
      lista,
      el('div', { class: 'secao__rodape' }, umaArea
        ? el('button', { class: 'botao botao--vazado', type: 'button', onclick: () => pesquisarArtigos(true) }, `Pesquisar todos os artigos de ${nomeCurto(a)} →`)
        : el('button', { class: 'botao botao--vazado', type: 'button', onclick: () => { escolherAreaArtigos(a.id); $('#a-areas').scrollIntoView({ behavior: 'smooth' }); } }, `Mais artigos de ${nomeCurto(a)} →`),
        el('a', { class: 'link-texto', href: `#/acervo?area=${a.id}` }, `Livros de ${nomeCurto(a)}`)));
    secao._destaque = { area: a, lista };
    return secao;
  });
  caixa.replaceChildren(...secoes);

  // Carrega cada prateleira quando ela se aproxima da tela
  if ('IntersectionObserver' in window) {
    observadorDestaques = new IntersectionObserver((entradas) => {
      for (const ent of entradas) if (ent.isIntersecting) { observadorDestaques.unobserve(ent.target); carregar(ent.target); }
    }, { rootMargin: '600px 0px' });
    secoes.forEach((s) => observadorDestaques.observe(s));
  } else secoes.forEach(carregar);
}

async function pesquisarArtigos(nova = false) {
  if (artigos.carregando) return;
  const termo = $('#a-busca').value.trim();
  if (!termo && !artigos.area) { escreverRotaArtigos(); renderizarDestaques(); return; }
  const lista = $('#a-fichas');
  if (nova) {
    observadorDestaques?.disconnect();
    $('#a-destaques').replaceChildren();
    artigos.pagina = 1; artigos.semFiltroDeCampo = false;
    lista.replaceChildren(el('li', { class: 'carregando' }, 'Consultando o OpenAlex…'));
    escreverRotaArtigos();
    renderizarFiltrosArtigos();
  }
  artigos.carregando = true;
  $('#a-mais').disabled = true;
  try {
    let resp = await fetch(montarUrlOpenAlex());
    if (resp.status === 400 && !artigos.semFiltroDeCampo) { // filtro de área não aceito: tenta sem ele
      artigos.semFiltroDeCampo = true;
      resp = await fetch(montarUrlOpenAlex());
    }
    if (resp.status === 429) throw new Error('O OpenAlex limitou as consultas por agora. Aguarde um minuto ou configure uma chave de API em assets/js/config.js.');
    if (!resp.ok) throw new Error(`O OpenAlex respondeu com erro ${resp.status}. Tente outro termo.`);
    const dados = await resp.json();
    artigos.total = dados.meta?.count || 0;
    let obras = (dados.results || []).map((w) => obraParaItem(w, artigos.area || undefined));
    if ($('#a-pdf').checked) obras = obras.filter((o) => o.pdf);
    if (nova) lista.replaceChildren();
    for (const o of obras) lista.append(ficha(o, { artigo: true }));
    if (nova && !lista.children.length) {
      lista.append(el('li', { class: 'vazio' }, el('strong', {}, 'Nenhum documento aberto nesta página de resultados'),
        'Desmarque “Só com PDF”, troque o tipo de documento ou use termos em inglês, que têm mais cobertura.'));
    }
    $('#a-resultado').replaceChildren(el('strong', {}, numero(artigos.total)), ' documentos de acesso aberto',
      artigos.semFiltroDeCampo ? ' (sem filtro de área)' : '');
    $('#a-mais').hidden = artigos.pagina * CONFIG.openalex.porPagina >= artigos.total;
  } catch (e) {
    if (nova) lista.replaceChildren();
    lista.append(el('li', { class: 'vazio' }, el('strong', {}, 'A consulta não foi concluída'), mensagemDeErro(e)));
  } finally {
    artigos.carregando = false;
    $('#a-mais').disabled = false;
  }
}

$('#form-artigos').addEventListener('submit', (e) => { e.preventDefault(); pesquisarArtigos(true); });
$('#a-mais').addEventListener('click', () => { artigos.pagina++; pesquisarArtigos(false); });

// ---------------------------------------------------------------- Busca do acervo
let temporizador;
$('#busca').addEventListener('input', (e) => {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => mudarFiltro({ q: e.target.value.trim() }), 180);
});
$('#form-busca').addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(temporizador);
  mudarFiltro({ q: $('#busca').value.trim() }, { rolar: true });
});

$('#mais').addEventListener('click', () => {
  const inicio = estado.visiveis;
  estado.visiveis += CONFIG.fichasPorPagina;
  const frag = document.createDocumentFragment();
  for (const i of estado.resultado.slice(inicio, estado.visiveis)) frag.append(ficha(i));
  $('#fichas').append(frag);
  const restantes = estado.resultado.length - estado.visiveis;
  $('#mais').hidden = restantes <= 0;
  $('#mais').textContent = `Mostrar mais obras (${numero(Math.max(0, restantes))} restantes)`;
});

$('#abrir-filtros').addEventListener('click', (e) => {
  const aberto = $('#painel-filtros').classList.toggle('aberto');
  e.currentTarget.setAttribute('aria-expanded', String(aberto));
});

// ---------------------------------------------------------------- Inicialização
async function iniciar() {
  atualizarContador();
  aplicarRota(); // mostra a vista certa enquanto o catálogo carrega
  $('#estantes').replaceChildren(el('p', { class: 'carregando' }, 'Abrindo o catálogo…'));
  try {
    const [cat, ar, col] = await Promise.all([
      fetch(CONFIG.catalogo).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch(CONFIG.areas).then((r) => r.json()),
      fetch(CONFIG.colecoes).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]);
    estado.areas = ar.areas;
    estado.origens = cat.meta.origens || [];
    estado.itens = cat.itens.map((i) => ({
      ...i,
      _busca: normalizar([i.titulo, ...(i.autores || []), i.ramo, i.secao, areaPorId(i.area)?.nome].join(' ')),
    }));

    const data = new Date(cat.meta.geradoEm).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
    $('#resumo-acervo').textContent = `${numero(cat.meta.total)} livros e apostilas gratuitos em ${estado.areas.filter((a) => a.total).length} áreas, mais artigos científicos, dossiês e teses de acesso aberto.`;
    $('#info-atualizacao').textContent = `Catálogo atualizado em ${data}, com ${numero(cat.meta.total)} obras.`;
    const lc = $('#lista-colecoes');
    for (const c of col) lc.append(el('li', {}, el('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.titulo)));

    montarArara();
    renderizarAbas();
    renderizarAreasArtigos();
    prepararFiltrosFixos();
    aplicarRota();
  } catch (e) {
    $('#t-destaque').textContent = 'O catálogo não foi carregado';
    $('#estantes').replaceChildren(el('p', { class: 'vazio' }, el('strong', {}, 'O catálogo não foi carregado'),
      'Se você abriu o arquivo direto do disco, sirva a pasta com um servidor local (por exemplo: npx serve .) ou rode npm start. Se o arquivo data/catalog.json não existir, gere-o com npm run coletar.'));
    console.error(e);
  }
}

window.addEventListener('hashchange', aplicarRota);
iniciar();
