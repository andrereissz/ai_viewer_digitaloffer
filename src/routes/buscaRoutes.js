import express from 'express';
import { buscarProdutosDigitalOfferPorNome, autenticarDigitalOffer, buscarImagemPorNativeId } from '../services/digitalofferApiService.js';
import { ranquearProdutosComIA } from '../services/aiRankingService.js';

const router = express.Router();

// ─── Formatação da resposta ───────────────────────────────────────────────────

function formatarProduto(produto, posicao) {
  const currentPrice = produto.currentPrice || {};
  const currentDePrice = produto.currentDePrice;
  const discountInfo = produto.discountInfo;
  const campaignInfo = produto.campaignInfo;
  const specialPromo = produto.specialPromo;

  let precoFinal = currentPrice.value1 ?? null;
  const precoDe = currentDePrice?.value1 ?? null;
  let precoSemDesconto = null;
  let descontoPercentual = null;
  let tipoPreco = 'venda';
  let nomeCampanha = null;

  if (campaignInfo?.value1 != null) {
    precoSemDesconto = precoDe ?? precoFinal;
    precoFinal = campaignInfo.value1;
    tipoPreco = 'encarte';
    nomeCampanha = campaignInfo.name || null;
  } else if (specialPromo?.value1 != null) {
    precoSemDesconto = precoDe ?? precoFinal;
    precoFinal = specialPromo.value1;
    tipoPreco = 'promocao';
  } else if (discountInfo?.value1 != null) {
    precoSemDesconto = precoDe ?? precoFinal;
    precoFinal = discountInfo.value1;
    tipoPreco = 'desconto_cadastrado';
  } else if (precoDe != null && precoFinal != null && precoDe > precoFinal) {
    precoSemDesconto = precoDe;
    tipoPreco = 'desconto_cadastrado';
  }

  if (precoSemDesconto != null && precoFinal != null && precoSemDesconto > precoFinal) {
    descontoPercentual = Math.round(((precoSemDesconto - precoFinal) / precoSemDesconto) * 100);
  }

  return {
    posicao,
    codigo: produto.prodId?.prod_id || null,
    codigo_barras: produto.codigoEan || null,
    nome: produto.name || null,
    laboratorio: produto.description || null,
    principio_ativo: produto.ms || null,
    grupo: produto.categories?.[0]?.name || null,
    departamento: produto.setor || null,
    estoque: parseFloat(currentPrice.qtdeUnid) || 0,
    ativo: !produto.inactive,
    imagem_id: produto.mediasList?.[0]?.nativeimage_id || null,
    controlado: produto.controlados === 'S',
    precos: {
      preco_final: precoFinal,
      preco_sem_desconto: precoSemDesconto,
      desconto_percentual: descontoPercentual,
      tipo_preco: tipoPreco,
      nome_campanha: nomeCampanha,
      data_inicio_campanha: null,
      data_fim_campanha: null,
      tem_oferta: tipoPreco !== 'venda',
    },
    relevancia_score: produto.relevancia_score ?? produto._score ?? null,
    origem_score: produto._score != null ? 'textual' : 'ia',
  };
}

// ─── Endpoint principal ───────────────────────────────────────────────────────

router.post('/api/buscar-medicamentos', async (req, res) => {
  try {
    const { query, limite } = req.body;
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({ erro: 'Header Authorization é obrigatório' });
    }

    if (!query || String(query).trim() === '') {
      return res.status(400).json({ erro: 'Query vazia' });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '');
    const termoBusca = String(query).trim();
    const limiteRequisicao = Number(limite) || 20;

    console.log(`\n========================================`);
    console.log(`[BUSCA] Termo: "${termoBusca}"`);
    console.log(`[BUSCA] Limite: ${limiteRequisicao}`);
    console.log(`========================================`);

    // 1) Busca via DigitalOffer
    const { produtos, metadados } = await buscarProdutosDigitalOfferPorNome(token, termoBusca, limiteRequisicao);

    if (produtos.length === 0) {
      return res.status(200).json({
        busca: { termo_original: termoBusca },
        metadados: { ...metadados, ordenado_por_ia: false },
        produtos: [],
      });
    }

    // 2) Ranqueamento por IA
    const { produtos: ranqueados, ranqueado } = await ranquearProdutosComIA(produtos, termoBusca);

    console.log(`\n========================================`);
    console.log(`[RESULTADO] ${ranqueados.length} produto(s)`);
    console.log(`[RESULTADO] Ranqueado por IA: ${ranqueado ? 'Sim' : 'Não'}`);
    console.log(`========================================\n`);

    return res.status(200).json({
      busca: { termo_original: termoBusca },
      metadados: {
        ...metadados,
        total_produtos: ranqueados.length,
        ordenado_por_ia: ranqueado,
      },
      produtos: ranqueados.map((p, idx) => formatarProduto(p, idx + 1)),
    });
  } catch (erro) {
    console.error('❌ Erro ao buscar medicamento:', erro);
    return res.status(500).json({
      erro: 'Erro ao processar busca',
      detalhes: erro.message,
    });
  }
});

router.post('/auth', async (req, res) => {
  try {
    const { username, password, store_id } = req.body;

    if (!username || !password || !store_id) {
      return res.status(400).json({ erro: 'username, password e store_id são obrigatórios' });
    }

    const token = await autenticarDigitalOffer(username, password, store_id);

    return res.status(200).json({ token });
  } catch (erro) {
    console.error('❌ Erro ao autenticar:', erro);
    return res.status(500).json({
      erro: 'Erro ao autenticar',
      detalhes: erro.message,
    });
  }
});

router.get('/api/buscar-imagem', async (req, res) => {
  try {
    const { native_image_id } = req.query;
    const authHeader = req.headers.authorization;

    if (!native_image_id) {
      return res.status(400).json({ erro: 'native_image_id é obrigatório na query' });
    }

    if (!authHeader) {
      return res.status(401).json({ erro: 'Header Authorization é obrigatório' });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '');

    console.log(`\n========================================`);
    console.log(`[IMAGEM] NativeImageId: "${native_image_id}"`);
    console.log(`========================================`);

    const data = await buscarImagemPorNativeId(token, native_image_id);
    const imageData = data[native_image_id];

    if (!imageData || !imageData.sourcestream) {
      return res.status(404).json({ erro: 'Imagem não encontrada' });
    }

    const buffer = Buffer.from(imageData.sourcestream, 'base64');
    res.set('Content-Type', 'image/jpeg');
    return res.send(buffer);
  } catch (erro) {
    console.error('❌ Erro ao buscar imagem:', erro);
    return res.status(500).json({
      erro: 'Erro ao processar imagem',
      detalhes: erro.message,
    });
  }
});

router.get('/', (req, res) => {
  res.json({ mensagem: 'API de busca DigitalOffer está rodando!' });
});

export { router };
