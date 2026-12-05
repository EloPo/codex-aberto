// Consultas ao OpenAlex compartilhadas pelo site (navegador) e pelo coletor (Node).
// Sem dependências: funciona como módulo ES nos dois ambientes.

export const OPENALEX = 'https://api.openalex.org/works';
export const CAMPOS = 'id,doi,display_name,publication_year,authorships,best_oa_location,open_access,primary_topic,language,type,cited_by_count,abstract_inverted_index';

// Busca booleana de cada área do acervo no OpenAlex (aspas = expressão exata).
export const BUSCA_POR_AREA = {
  'ia-dados': '"machine learning" OR "deep learning" OR "artificial intelligence" OR "data science"',
  seguranca: 'cybersecurity OR "intrusion detection" OR cryptography OR malware OR "information security"',
  fronteiras: 'blockchain OR "quantum computing" OR "smart contracts" OR "quantum algorithms"',
  'bancos-de-dados': 'database OR SQL OR NoSQL OR "query processing" OR "data management"',
  'nuvem-devops': '"cloud computing" OR DevOps OR "continuous integration" OR kubernetes OR microservices',
  redes: '"computer networks" OR "software-defined networking" OR "network protocols" OR "wireless networks"',
  'web-mobile': '"web applications" OR "mobile applications" OR "web development" OR android',
  'jogos-graficos': '"computer graphics" OR "video games" OR "game development" OR rendering',
  'hardware-iot': '"internet of things" OR "embedded systems" OR FPGA OR "edge computing"',
  sistemas: '"operating systems" OR compilers OR "parallel computing" OR "computer architecture"',
  'engenharia-software': '"software engineering" OR "software testing" OR "software architecture" OR "agile development"',
  fundamentos: 'algorithms OR "data structures" OR "computational complexity" OR "graph theory"',
  programacao: '"programming languages" OR "programming education" OR "functional programming" OR "type systems"',
};

// Artigos e revisões de acesso aberto, mais citados desde 2018, em Ciência da Computação (campo 17).
export function urlDestaques(areaId, { porPagina = 25, idioma = '', mailto = '', apiKey = '', semCampo = false } = {}) {
  const filtros = ['open_access.is_oa:true', 'type:article|review', 'publication_year:>2017'];
  if (!semCampo) filtros.push('primary_topic.field.id:17');
  if (idioma) filtros.push(`language:${idioma}`);
  const p = new URLSearchParams({
    search: BUSCA_POR_AREA[areaId] || areaId,
    filter: filtros.join(','),
    sort: 'cited_by_count:desc',
    per_page: String(porPagina),
    select: CAMPOS,
  });
  if (mailto) p.set('mailto', mailto);
  if (apiKey) p.set('api_key', apiKey);
  return `${OPENALEX}?${p}`;
}

export function reconstruirResumo(indice) {
  if (!indice) return '';
  const palavras = [];
  for (const [p, posicoes] of Object.entries(indice)) for (const pos of posicoes) palavras[pos] = p;
  const texto = palavras.filter(Boolean).join(' ');
  return texto.length > 420 ? texto.slice(0, 420).replace(/\s\S*$/, '') + '…' : texto;
}

const IDIOMAS = { pt: 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', de: 'Alemão', zh: 'Chinês' };

// Converte uma obra do OpenAlex no formato de ficha do Codex Aberto.
export function obraParaItem(w, area) {
  const pdf = w.best_oa_location?.pdf_url || null;
  const sub = w.primary_topic?.subfield?.display_name || w.primary_topic?.field?.display_name || 'Pesquisa';
  return {
    id: 'oa-' + (w.id || '').split('/').pop(),
    titulo: w.display_name || 'Sem título',
    autores: (w.authorships || []).slice(0, 5).map((a) => a.author?.display_name).filter(Boolean),
    url: w.open_access?.oa_url || w.best_oa_location?.landing_page_url || pdf || w.doi || w.id,
    pdf,
    formatos: pdf ? ['PDF'] : ['HTML'],
    idioma: IDIOMAS[w.language] || (w.language ? w.language.toUpperCase() : '—'),
    ano: w.publication_year,
    area: area || (w.primary_topic?.field?.id?.endsWith('/17') ? 'fundamentos' : 'sistemas'),
    ramo: sub,
    tipo: w.type,
    doi: w.doi,
    citacoes: w.cited_by_count,
    resumo: reconstruirResumo(w.abstract_inverted_index),
  };
}

// Prefere artigos com PDF (dá para ler na hora) sem perder a ordem por citações.
export function escolherDestaques(itens, n = 10) {
  const vistos = new Set();
  const unicos = itens.filter((i) => i.titulo && !vistos.has(i.titulo.toLowerCase()) && vistos.add(i.titulo.toLowerCase()));
  return [...unicos.filter((i) => i.pdf), ...unicos.filter((i) => !i.pdf)].slice(0, n);
}
