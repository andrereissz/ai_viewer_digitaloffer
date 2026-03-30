import express from 'express';
import { buscarProdutosDigitalOfferPorNome } from '../services/digitalofferApiService.js';
import { ranquearProdutosComIA } from '../services/aiRankingService.js';

const router = express.Router();

// ─── Formatação da resposta ───────────────────────────────────────────────────

function formatarProduto(produto, posicao) {
  const preco = produto.preco || produto.price || {};
  const precoFinal = preco.preco_final ?? preco.value1 ?? null;
  const precoSemDesconto = preco.preco_sem_desconto ?? preco.value2 ?? null;

  return {
    posicao,
    codigo: produto.codigo || produto.prod_id || produto.id || null,
    codigo_barras: produto.codigoBarras || produto.barcode || null,
    nome: produto.nome || produto.productName || null,
    laboratorio: produto.nomeLaboratorio || produto.laboratory || null,
    principio_ativo: produto.nomePrincipioAtivo || produto.activeIngredient || null,
    grupo: produto.nomeGrupo || produto.group || null,
    departamento: produto.nomeDepartamento || produto.department || null,
    estoque: produto.quantidadeEstoque ?? produto.stock ?? 0,
    ativo: produto.ativo ?? true,
    precos: {
      preco_final: precoFinal,
      preco_sem_desconto: precoSemDesconto,
      desconto_percentual: preco.desconto_percentual ?? null,
      tipo_preco: preco.tipo_preco ?? null,
      nome_campanha: preco.nome_campanha ?? null,
      data_inicio_campanha: preco.data_inicio ?? null,
      data_fim_campanha: preco.data_fim ?? null,
      tem_oferta: ['encarte', 'promocao'].includes(preco.tipo_preco),
    },
    relevancia_score: produto.relevancia_score ?? produto._score ?? null,
    origem_score: produto._score != null ? 'textual' : 'ia',
  };
}

// ─── Endpoint principal ───────────────────────────────────────────────────────

router.post('/api/buscar-medicamentos', async (req, res) => {
  try {
    const { query, limite } = req.body;

    if (!query || String(query).trim() === '') {
      return res.status(400).json({ erro: 'Query vazia' });
    }

    const termoBusca = String(query).trim();
    const limiteRequisicao = Number(limite) || 20;

    console.log(`\n========================================`);
    console.log(`[BUSCA] Termo: "${termoBusca}"`);
    console.log(`[BUSCA] Limite: ${limiteRequisicao}`);
    console.log(`========================================`);

    // 1) Busca via DigitalOffer
    const { produtos, metadados } = await buscarProdutosDigitalOfferPorNome(termoBusca, limiteRequisicao);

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

router.get('/', (req, res) => {
  res.json({ mensagem: 'API de busca DigitalOffer está rodando!' });
});

export { router };
