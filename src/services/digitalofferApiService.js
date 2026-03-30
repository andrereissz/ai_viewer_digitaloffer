import axios from 'axios';
import {
  DIGITALOFFER_BASE_URL,
  DIGITALOFFER_TOKEN,
  DIGITALOFFER_STORE_ID,
  DIGITALOFFER_USERNAME,
  DIGITALOFFER_PASSWORD,
} from '../config/env.js';

const TIMEOUT_BUSCA = 20000;
const TIMEOUT_AUTH = 15000;

// ─── Estado do token ─────────────────────────────────────────────────────────

let tokenAtual = DIGITALOFFER_TOKEN || null;

// ─── Cliente HTTP ─────────────────────────────────────────────────────────────

function validarConfiguracao() {
  if (!DIGITALOFFER_BASE_URL) {
    throw new Error('DIGITALOFFER_BASE_URL não configurada. Defina em .env ou .env.local.');
  }

  if (!tokenAtual && (!DIGITALOFFER_USERNAME || !DIGITALOFFER_PASSWORD)) {
    throw new Error('DIGITALOFFER_TOKEN ou DIGITALOFFER_USERNAME/PASSWORD devem estar configurados em .env ou .env.local.');
  }
}

function criarCliente(token) {
  return axios.create({
    baseURL: `${DIGITALOFFER_BASE_URL}/ofertadigitalrest`,
    timeout: TIMEOUT_BUSCA,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
}

// ─── Autenticação ────────────────────────────────────────────────────────────

async function autenticar() {
  if (tokenAtual) {
    return tokenAtual;
  }

  console.log(`[DIGITALOFFER] Autenticando usuário "${DIGITALOFFER_USERNAME}"...`);

  const response = await axios.post(
    `${DIGITALOFFER_BASE_URL}/ofertadigitalrest/users/autenthication`,
    {
      username: DIGITALOFFER_USERNAME,
      password: DIGITALOFFER_PASSWORD,
      store_id: DIGITALOFFER_STORE_ID,
      role: null,
    },
    { timeout: TIMEOUT_AUTH, headers: { 'Content-Type': 'application/json' } }
  );

  const novoToken = response.data?.currentToken;
  if (!novoToken) {
    throw new Error('Autenticação falhou: token não retornado pela API.');
  }

  tokenAtual = novoToken;
  console.log(`[DIGITALOFFER] Autenticação OK`);
  return tokenAtual;
}

async function obterClienteAutenticado() {
  validarConfiguracao();
  const token = await autenticar();
  return criarCliente(token);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function normalizarTexto(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS_BUSCA = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'em', 'para', 'com', 'sem']);

const FORMAS_FARMACEUTICAS = [
  {
    id: 'gotas',
    termosBusca: ['gota', 'gotas', 'gts'],
    regexFortes: [/\bgota\b/, /\bgotas\b/, /\bgts\b/],
    regexSuaves: [/\bliq\b/, /\bliquido\b/, /\bsol\b/, /\bsolucao\b/, /\bsusp\b/, /\bsuspensao\b/, /\bxarope\b/, /\bxpe\b/, /\bml\b/, /\b\d+ml\b/],
    regexConflito: [/\bcomprimido\b/, /\bcomprimidos\b/, /\bcp\b/, /\bcps\b/, /\bcpr\b/, /\bcprs\b/, /\b\d+cp\b/, /\b\d+cps\b/, /\bcapsula\b/, /\bcapsulas\b/, /\bcaps\b/, /\bcap\b/],
  },
  {
    id: 'comprimido',
    termosBusca: ['comprimido', 'comprimidos', 'cp', 'cps', 'cpr', 'cprs', 'capsula', 'capsulas', 'cap', 'caps', 'dragea', 'drageas'],
    regexFortes: [/\bcomprimido\b/, /\bcomprimidos\b/, /\bcp\b/, /\bcps\b/, /\bcpr\b/, /\bcprs\b/, /\b\d+cp\b/, /\b\d+cps\b/, /\bcapsula\b/, /\bcapsulas\b/, /\bcaps\b/, /\bcap\b/, /\bdragea\b/, /\bdrageas\b/],
    regexSuaves: [],
    regexConflito: [/\bgota\b/, /\bgotas\b/, /\bgts\b/, /\bliq\b/, /\bliquido\b/, /\bsol\b/, /\bsolucao\b/, /\bsusp\b/, /\bsuspensao\b/, /\bxarope\b/, /\bxpe\b/, /\bml\b/, /\b\d+ml\b/],
  },
];

const TERMOS_FORMA = new Set(FORMAS_FARMACEUTICAS.flatMap(forma => forma.termosBusca));

function montarTextoBuscaProduto(produto) {
  if (typeof produto === 'string') {
    return produto;
  }

  return [
    produto?.nome || produto?.productName,
    produto?.nomePrincipioAtivo,
    produto?.nomeLaboratorio,
    ...(Array.isArray(produto?.tags) ? produto.tags : []),
  ]
    .filter(Boolean)
    .join(' ');
}

function calcularScoreTextoBase(textoProduto, termoBusca) {
  const produto = normalizarTexto(textoProduto);
  const busca = normalizarTexto(termoBusca);

  if (!produto || !busca) return 0;
  if (produto === busca) return 100;
  if (produto.startsWith(busca)) return 90;

  const palavrasBusca = busca.split(' ').filter(p => p.length > 1);
  const todasPresentes = palavrasBusca.every(palavra => produto.includes(palavra));
  if (todasPresentes) {
    const palavrasProduto = produto.split(' ').length;
    const bonus = Math.max(0, 10 - (palavrasProduto - palavrasBusca.length) * 2);
    return 70 + bonus;
  }

  const palavrasSignificativas = palavrasBusca.filter(p => p.length >= 3);
  const presentes = palavrasSignificativas.filter(palavra => produto.includes(palavra));
  if (presentes.length > 0) {
    return Math.round((presentes.length / palavrasSignificativas.length) * 50);
  }

  return 0;
}

function extrairPreferenciasBusca(termoBusca) {
  const termoOriginal = String(termoBusca || '').trim();
  const termoNormalizado = normalizarTexto(termoOriginal);
  const tokens = termoNormalizado.split(' ').filter(Boolean);
  const formasSolicitadas = FORMAS_FARMACEUTICAS
    .filter(forma => forma.termosBusca.some(termo => tokens.includes(termo)))
    .map(forma => forma.id);

  const tokensBase = tokens.filter(token => {
    if (STOPWORDS_BUSCA.has(token)) return false;
    if (TERMOS_FORMA.has(token)) return false;
    if (/^\d+$/.test(token)) return false;
    if (/^\d+(mg|ml|g|mcg|ui)$/i.test(token)) return false;
    return token.length >= 2;
  });

  const termoBase = tokensBase.join(' ').trim();
  const termoPrincipal = tokensBase.length > 1 ? tokensBase[0] : '';
  const termosConsulta = [];

  for (const termo of [termoOriginal, termoBase, termoPrincipal]) {
    const termoLimpo = String(termo || '').trim();
    if (!termoLimpo) continue;
    if (termosConsulta.some(item => normalizarTexto(item) === normalizarTexto(termoLimpo))) continue;
    termosConsulta.push(termoLimpo);
  }

  return {
    termoOriginal,
    termoNormalizado,
    formasSolicitadas,
    termoBase,
    termosConsulta,
  };
}

function temRegex(texto, regexes) {
  return regexes.some(regex => regex.test(texto));
}

function avaliarCompatibilidadeForma(nomeProduto, preferenciasBusca) {
  const textoProduto = normalizarTexto(nomeProduto);

  if (!textoProduto || !preferenciasBusca || preferenciasBusca.formasSolicitadas.length === 0) {
    return { bonus: 0, compatibilidade: 'neutra' };
  }

  let bonus = 0;
  let encontrouForte = false;
  let encontrouSuave = false;
  let encontrouConflito = false;

  for (const formaId of preferenciasBusca.formasSolicitadas) {
    const forma = FORMAS_FARMACEUTICAS.find(item => item.id === formaId);
    if (!forma) continue;

    if (temRegex(textoProduto, forma.regexFortes)) {
      bonus += 35;
      encontrouForte = true;
      continue;
    }

    if (temRegex(textoProduto, forma.regexSuaves)) {
      bonus += 18;
      encontrouSuave = true;
    }

    if (temRegex(textoProduto, forma.regexConflito)) {
      encontrouConflito = true;
    }
  }

  if (!encontrouForte && !encontrouSuave && encontrouConflito) {
    bonus -= 25;
  }

  return {
    bonus,
    compatibilidade: encontrouForte ? 'forte' : encontrouSuave ? 'suave' : encontrouConflito ? 'conflitante' : 'neutra',
  };
}

function calcularScoreSimilaridade(produto, termoBusca, preferenciasBusca = extrairPreferenciasBusca(termoBusca)) {
  const nomeProduto = typeof produto === 'string' ? produto : (produto?.nome || produto?.productName);
  const textoBuscaProduto = montarTextoBuscaProduto(produto);
  const scoreOriginal = calcularScoreTextoBase(textoBuscaProduto, termoBusca);
  const scoreTermoBase = preferenciasBusca.termoBase
    ? calcularScoreTextoBase(textoBuscaProduto, preferenciasBusca.termoBase)
    : 0;
  const scoreTexto = Math.max(scoreOriginal, scoreTermoBase);
  const { bonus } = avaliarCompatibilidadeForma(nomeProduto, preferenciasBusca);

  return Math.max(0, scoreTexto + bonus);
}

// ─── Chamadas à API ────────────────────────────────────────────────────────────

async function buscarProdutosPorTermo(cliente, termoBusca, storeId, limite) {
  const response = await cliente.post('/products/search', {
    store_id: storeId,
    productName: termoBusca,
    categories: [''],
    lowPrice: null,
    upperPrice: null,
    pagination: {
      startWith: '0',
      maxSize: String(limite),
      calculateTotal: true,
    },
  });

  console.log(`[DIGITALOFFER] search status: ${response.status}`);

  const data = response.data;
  if (Array.isArray(data)) return data;
  if (data?.produtos && Array.isArray(data.produtos)) return data.produtos;
  if (data?.products && Array.isArray(data.products)) return data.products;

  // Tenta encontrar qualquer array na resposta
  if (data && typeof data === 'object') {
    for (const chave of Object.keys(data)) {
      if (Array.isArray(data[chave])) {
        console.log(`[DIGITALOFFER] Lista encontrada em data.${chave} (${data[chave].length} itens)`);
        return data[chave];
      }
    }
  }

  console.warn(`[DIGITALOFFER] Resposta inesperada:`, JSON.stringify(data).substring(0, 300));
  return [];
}

async function buscarImagensProdutos(cliente, nativeImagesIds) {
  try {
    const response = await cliente.post('/products/requestimages', { nativeImagesIds });
    return response.data;
  } catch (erro) {
    console.warn(`[DIGITALOFFER] Falha ao buscar imagens: ${erro.message}`);
    return null;
  }
}

// ─── Filtro de relevância ────────────────────────────────────────────────────

const SCORE_MINIMO = 40;

function filtrarEOrdenarPorRelevancia(produtos, termoBusca, preferenciasBusca) {
  return produtos
    .map(produto => {
      const nome = produto.nome || produto.productName || '';
      const compatibilidadeForma = avaliarCompatibilidadeForma(nome, preferenciasBusca);
      return {
        ...produto,
        _score: calcularScoreSimilaridade(produto, termoBusca, preferenciasBusca),
        _forma_compatibilidade: compatibilidadeForma.compatibilidade,
        _forma_bonus: compatibilidadeForma.bonus,
      };
    })
    .filter(p => p._score >= SCORE_MINIMO)
    .sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score;
      if (b._forma_bonus !== a._forma_bonus) return b._forma_bonus - a._forma_bonus;
      return 0;
    });
}

// ─── Função principal ─────────────────────────────────────────────────────────

async function buscarProdutosDigitalOfferPorNome(termoBusca, limite = 20) {
  const cliente = await obterClienteAutenticado();
  const storeId = DIGITALOFFER_STORE_ID;
  const termoNormalizado = termoBusca.trim();
  const preferenciasBusca = extrairPreferenciasBusca(termoNormalizado);

  console.log(`\n========================================`);
  console.log(`[DIGITALOFFER] Buscando: "${termoNormalizado}"`);
  console.log(`========================================`);

  let produtos = [];

  try {
    for (const termoConsulta of preferenciasBusca.termosConsulta) {
      console.log(`[DIGITALOFFER] Tentando termo: "${termoConsulta}"`);
      produtos = await buscarProdutosPorTermo(cliente, termoConsulta, storeId, limite * 2);

      if (produtos.length > 0) {
        console.log(`[DIGITALOFFER] Encontrados ${produtos.length} produto(s) para "${termoConsulta}"`);
        break;
      }
    }
  } catch (erro) {
    if (erro.response?.status === 401 || erro.response?.status === 403) {
      console.log(`[DIGITALOFFER] Token expirado, reautenticando...`);
      tokenAtual = null;
      const novoCliente = await obterClienteAutenticado();

      for (const termoConsulta of preferenciasBusca.termosConsulta) {
        produtos = await buscarProdutosPorTermo(novoCliente, termoConsulta, storeId, limite * 2);
        if (produtos.length > 0) break;
      }
    } else {
      console.error(`[DIGITALOFFER] Erro na busca:`, erro.message);
      throw new Error(`Falha ao consultar API DigitalOffer: ${erro.message}`);
    }
  }

  if (produtos.length === 0) {
    return {
      produtos: [],
      metadados: {
        termo_original: termoNormalizado,
        metodo_busca: 'digitaloffer-search',
        busca_expandida: preferenciasBusca.termosConsulta.length > 1,
        termos_consultados: preferenciasBusca.termosConsulta,
        forma_solicitada: preferenciasBusca.formasSolicitadas,
        total_bruto: 0,
        total_apos_filtro: 0,
        total_com_estoque: 0,
        total_enriquecido: 0,
      },
    };
  }

  // Filtra por relevância textual
  const filtrados = filtrarEOrdenarPorRelevancia(produtos, termoNormalizado, preferenciasBusca);
  const selecionados = filtrados.slice(0, limite);

  console.log(`[DIGITALOFFER] ${produtos.length} brutos → ${filtrados.length} relevantes → ${selecionados.length} selecionados`);

  return {
    produtos: selecionados,
    metadados: {
      termo_original: termoNormalizado,
      metodo_busca: 'digitaloffer-search',
      busca_expandida: preferenciasBusca.termosConsulta.length > 1,
      termos_consultados: preferenciasBusca.termosConsulta,
      forma_solicitada: preferenciasBusca.formasSolicitadas,
      total_bruto: produtos.length,
      total_apos_filtro: filtrados.length,
      total_com_estoque: selecionados.length,
      total_enriquecido: selecionados.length,
    },
  };
}

export { buscarProdutosDigitalOfferPorNome, calcularScoreSimilaridade };
