import assert from 'node:assert/strict';
import { __testables } from '../functions/api/busca-assunto.js';
import { geminiJson } from '../functions/lib/ia.js';

const {
  ehUrlIndiceOuTagRuido,
  avaliarArtigoContraPlano,
  deduplicarEOrdenarComPlano,
  aplicarCoesaoInterVeiculos,
  calcularCoberturaEspectro,
  executarJuizSemantico,
  calcularQualidadeComparacao,
} = __testables;

let passou = 0;
async function teste(nome, fn) {
  await fn();
  passou++;
  console.log(`✔ ${nome}`);
}

// 1. Filtro anti-ruído de URLs
await teste('Filtro anti-ruído rejeita páginas de índice, tag, autor, categoria e homepage pura', () => {
  assert.equal(ehUrlIndiceOuTagRuido('https://g1.globo.com/tudo-sobre/copom/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://www.estadao.com.br/tag/taxa-selic/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://www.folha.uol.com.br/autor/fulano-de-tal/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://www.cartacapital.com.br/categoria/economia/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://www.cnnbrasil.com.br/ultimas-noticias/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://g1.globo.com/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://www.nytimes.com/'), true);
  assert.equal(ehUrlIndiceOuTagRuido('https://oglobo.globo.com/economia'), true);

  // Matérias reais devem passar (false = não é ruído)
  assert.equal(
    ehUrlIndiceOuTagRuido('https://g1.globo.com/economia/noticia/2026/11/28/copom-mantem-taxa-selic-em-decisao-unanime.ghtml'),
    false
  );
  assert.equal(
    ehUrlIndiceOuTagRuido('https://www.reuters.com/markets/rates-bonds/brazil-central-bank-holds-selic-rate-2026-11-28/'),
    false
  );
  assert.equal(
    ehUrlIndiceOuTagRuido('https://news.google.com/rss/articles/CBMiWmh0dHBzOi8vZzEuZ2xvYm8uY29t'),
    false
  );
});

// 2. Classificação aderencia (exato, alto, relacionado) e espelho rel === relevancia
await teste('Classifica aderencia em exato, alto e relacionado e garante rel === relevancia', () => {
  const planoSelic = {
    qSemPais: 'taxa selic copom',
    coreBuckets: [
      { id: 'c1', isCore: true, isModifier: false, terms: ['selic', 'taxa selic'] },
      { id: 'c2', isCore: true, isModifier: false, terms: ['copom', 'banco central'] },
    ],
    auxBuckets: [
      { id: 'a1', isCore: false, isModifier: false, terms: ['juros', 'inflacao'] },
    ],
    countryTokensSet: new Set(['brasil']),
    numerosContexto: new Set(),
  };

  const nowIso = new Date().toISOString();

  const artExato = {
    titulo: 'Copom decide manter taxa Selic em reunião unânime',
    resumo: 'Banco Central cita inflação pressionada.',
    url: 'https://g1.globo.com/economia/noticia/2026/11/28/copom-mantem-selic.ghtml',
    publicadoEm: nowIso,
  };
  const artAlto = {
    titulo: 'Decisão sobre a Selic agita mercado financeiro',
    resumo: 'Analistas aguardam ata do Copom divulgada nesta semana.',
    url: 'https://www.estadao.com.br/economia/2026/11/28/decisao-selic-agita-mercado/',
    publicadoEm: nowIso,
  };
  const artRelacionado = {
    titulo: 'Mercado reage a projeções de juros para o próximo ano',
    resumo: 'Economistas revisam expectativas após fala do presidente do Banco Central sobre a Selic.',
    url: 'https://www.folha.uol.com.br/mercado/2026/11/28/projecoes-juros-proximo-ano.shtml',
    publicadoEm: nowIso,
  };
  const artRuidoUrl = {
    titulo: 'Tudo sobre Selic e Copom',
    resumo: 'Veja as últimas notícias.',
    url: 'https://g1.globo.com/tudo-sobre/selic/',
    publicadoEm: nowIso,
  };

  const avExato = avaliarArtigoContraPlano(artExato, planoSelic);
  const avAlto = avaliarArtigoContraPlano(artAlto, planoSelic);
  const avRel = avaliarArtigoContraPlano(artRelacionado, planoSelic);

  assert.equal(avExato.aprovado, true);
  assert.equal(avExato.aderencia, 'exato');

  assert.equal(avAlto.aprovado, true);
  assert.equal(avAlto.aderencia, 'alto');

  assert.equal(avRel.aprovado, true);
  // Todos os core estão no resumo, portanto 'alto'; vamos testar também um caso puramente 'relacionado' (1 core no resumo + 1 aux no resumo)
  const artPuramenteRel = {
    titulo: 'Setor industrial reduz investimentos no trimestre',
    resumo: 'Empresários citam patamar da Selic e temores de inflação.',
    url: 'https://www.poder360.com.br/economia/2026/11/28/setor-industrial-reduz-investimentos/',
    publicadoEm: nowIso,
  };
  const avPuramenteRel = avaliarArtigoContraPlano(artPuramenteRel, planoSelic);
  assert.equal(avPuramenteRel.aprovado, true);
  assert.equal(avPuramenteRel.aderencia, 'relacionado');

  const ordenados = deduplicarEOrdenarComPlano(
    [artPuramenteRel, artAlto, artExato, artRuidoUrl],
    planoSelic,
    10
  );
  // artRuidoUrl deve ser descartado pelo filtro anti-ruído de URL
  assert.equal(ordenados.length, 3);
  assert.equal(ordenados[0].aderencia, 'exato');
  assert.equal(ordenados[1].aderencia, 'alto');
  assert.equal(ordenados[2].aderencia, 'relacionado');
  for (const a of ordenados) {
    assert.equal(typeof a.relevancia, 'number');
    assert.equal(a.rel, a.relevancia);
  }
});

// 3. Coesão inter-veículos
await teste('Coesão inter-veículos aplica bônus de +25 pts e gera consensoLexical', () => {
  const gruposEntrada = [
    {
      veiculo: 'g1',
      vies: 'I',
      artigos: [
        { titulo: 'Copom mantém Selic em 12% e cita inflação de alimentos', relevancia: 100, rel: 100, aderencia: 'exato' },
        { titulo: 'Agenda cultural do fim de semana no Rio', relevancia: 40, rel: 40, aderencia: 'relacionado' },
      ],
    },
    {
      veiculo: 'Estadão',
      vies: 'D',
      artigos: [
        { titulo: 'Decisão do Copom mantém Selic e alerta para inflação persistente', relevancia: 95, rel: 95, aderencia: 'exato' },
      ],
    },
    {
      veiculo: 'CartaCapital',
      vies: 'E',
      artigos: [
        { titulo: 'Copom segura Selic e críticos cobram corte diante da inflação', relevancia: 90, rel: 90, aderencia: 'exato' },
      ],
    },
  ];

  const { grupos, consensoLexical, tokensCompartilhados } = aplicarCoesaoInterVeiculos(gruposEntrada);
  assert.ok(tokensCompartilhados.includes('copom'));
  assert.ok(tokensCompartilhados.includes('selic'));
  assert.ok(tokensCompartilhados.includes('inflacao'));

  const g1 = grupos.find((g) => g.veiculo === 'g1');
  assert.equal(g1.artigos[0].relevancia, 125);
  assert.equal(g1.artigos[0].rel, 125);
  // Artigo fora do evento principal não recebe bônus
  assert.equal(g1.artigos[1].relevancia, 40);
  assert.equal(g1.artigos[1].rel, 40);
  assert.ok(Array.isArray(consensoLexical) && consensoLexical.length >= 2);
});

// 4. Cálculo de coberturaEspectro e detecção de pontoCego
await teste('Calcula coberturaEspectro corretamente e detecta Ponto Cego', () => {
  const mkG = (veiculo, vies) => ({ veiculo, vies, artigos: [{ titulo: 'Manchete', relevancia: 100 }] });

  // Caso 1: Ponto Cego à Esquerda (0 veículos E, 2 I, 2 D)
  const cob1 = calcularCoberturaEspectro([
    mkG('g1', 'I'),
    mkG('O Globo', 'I'),
    mkG('Estadão', 'D'),
    mkG('Poder360', 'D'),
  ]);
  assert.equal(cob1.E, 0);
  assert.equal(cob1.I, 2);
  assert.equal(cob1.D, 2);
  assert.equal(cob1.totalVeiculos, 4);
  assert.equal(cob1.pctE + cob1.pctI + cob1.pctD, 100);
  assert.ok(cob1.pontoCego !== null);
  assert.equal(cob1.pontoCego.lado, 'E');
  assert.equal(cob1.pontoCego.rotulo, 'Esquerda');

  // Caso 2: Ponto Cego à Direita por <= 15% (1 D em 7 veículos, com 3 E)
  const cob2 = calcularCoberturaEspectro([
    mkG('V1', 'E'), mkG('V2', 'E'), mkG('V3', 'E'),
    mkG('V4', 'I'), mkG('V5', 'I'), mkG('V6', 'I'),
    mkG('V7', 'D'),
  ]);
  assert.equal(cob2.pctD, 14);
  assert.ok(cob2.pontoCego !== null);
  assert.equal(cob2.pontoCego.lado, 'D');
  assert.equal(cob2.pontoCego.rotulo, 'Direita');

  // Caso 3: Cobertura equilibrada -> sem ponto cego
  const cob3 = calcularCoberturaEspectro([
    mkG('CartaCapital', 'E'),
    mkG('g1', 'I'),
    mkG('Estadão', 'D'),
  ]);
  assert.equal(cob3.pontoCego, null);
  assert.equal(cob3.totalVeiculos, 3);
});

// 5. Juiz Semântico: trava de segurança + aplicação correta de vereditos e consenso
await teste('Juiz Semântico aplica vereditos, enfoque, consenso e aciona trava de segurança se descartar tudo', async () => {
  const gruposBase = [
    {
      veiculo: 'CartaCapital',
      vies: 'E',
      artigos: [
        { titulo: 'Copom mantém Selic e gera debate sobre crescimento', resumo: 'Economistas criticam juros altos.', relevancia: 100, rel: 100, aderencia: 'alto' },
      ],
    },
    {
      veiculo: 'Estadão',
      vies: 'D',
      artigos: [
        { titulo: 'Banco Central segura Selic para conter expectativas de inflação', resumo: 'Mercado vê decisão como técnica.', relevancia: 95, rel: 95, aderencia: 'alto' },
      ],
    },
    {
      veiculo: 'g1',
      vies: 'I',
      artigos: [
        { titulo: 'Receita de bolo de cenoura viraliza nas redes', resumo: 'Assunto completamente alheio.', relevancia: 50, rel: 50, aderencia: 'relacionado' },
      ],
    },
  ];

  // 5a. Trava de segurança: mock descarta TODOS os artigos -> não zera resultados e degrada para 'relacionado'
  const mockDescartaTudo = async () => ({
    ok: true,
    modelo: 'gemini-3.5-flash',
    data: {
      avaliacoes: [
        { id: 1, veredito: 'descartar', enfoque: '' },
        { id: 2, veredito: 'descartar', enfoque: '' },
        { id: 3, veredito: 'descartar', enfoque: '' },
      ],
      consenso: [],
    },
  });

  const resTrava = await executarJuizSemantico({
    termo: 'Taxa Selic e Copom',
    grupos: gruposBase,
    tempoRestanteMs: 4000,
    chamarJuizFn: mockDescartaTudo,
  });
  assert.equal(resTrava.juizSemantico.ativo, true);
  assert.equal(resTrava.juizSemantico.removidos, 0);
  assert.equal(resTrava.grupos.length, 3);
  for (const g of resTrava.grupos) {
    assert.equal(g.artigos[0].aderencia, 'relacionado');
    assert.equal(g.artigos[0].juizAvaliado, true);
  }

  // 5b. Aplicação normal de vereditos, remoção de falso positivo, enfoque e consenso
  const mockNormal = async () => ({
    ok: true,
    modelo: 'gemini-3.5-flash',
    data: {
      avaliacoes: [
        { id: 1, veredito: 'exato', enfoque: 'Destaca impacto dos juros altos no ritmo de crescimento.' },
        { id: 2, veredito: 'exato', enfoque: 'Enfatiza controle das expectativas de inflação pelo BC.' },
        { id: 3, veredito: 'descartar', enfoque: '' },
      ],
      consenso: [
        'O Copom decidiu manter a taxa básica de juros Selic inalterada.',
        'A decisão repercutiu entre analistas de mercado e economistas.',
      ],
    },
  });

  const resNormal = await executarJuizSemantico({
    termo: 'Taxa Selic e Copom',
    grupos: gruposBase,
    tempoRestanteMs: 4000,
    chamarJuizFn: mockNormal,
  });
  assert.equal(resNormal.juizSemantico.ativo, true);
  assert.equal(resNormal.juizSemantico.modelo, 'gemini-3.5-flash');
  assert.equal(resNormal.juizSemantico.avaliados, 3);
  assert.equal(resNormal.juizSemantico.removidos, 1);
  assert.equal(resNormal.grupos.length, 2);
  assert.equal(resNormal.grupos.some((g) => g.veiculo === 'g1'), false);
  assert.equal(resNormal.grupos[0].melhorAderencia, 'exato');
  assert.ok(resNormal.grupos[0].artigos[0].enfoque.length > 10);
  assert.equal(resNormal.grupos[0].artigos[0].rel, resNormal.grupos[0].artigos[0].relevancia);
  assert.equal(resNormal.consensoFactual.length, 2);
  assert.equal(calcularQualidadeComparacao(resNormal.grupos), 'media');
});

// 6. geminiJson sem chaves retorna fallback seguro sem lançar exceção e usa modelo padrão gemini-3.5-flash
await teste('geminiJson sem chaves retorna { ok: false, motivo: sem_chave, modelo: gemini-3.5-flash }', async () => {
  const res = await geminiJson({ prompt: 'Teste', env: {} });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, 'sem_chave');
  assert.equal(res.modelo, 'gemini-3.5-flash');
});

console.log(`\n✅ Todos os ${passou} testes passaram com sucesso!`);
