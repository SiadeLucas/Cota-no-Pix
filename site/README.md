# Site do Cota no Pix · Hacklab Glina 2026 · Desafio 08

Feito por Maia-eng, a partir do repositório original `Maia-eng/cota-no-pix`.

Site estático (HTML, CSS e JavaScript puro, sem build) que apresenta a solução **Cota no Pix** do desafio "Do Pix à cota em 60 segundos".

## Seções

- **Início**: proposta, botões de ação, destaque da operação em 60 s (orçamento por etapa e tempos medidos) e vídeo pitch.
- **01 · Como funciona**: os três pilares (chave, conversão, confiança), jornada com o celular fixo que troca de tela ao rolar, fluxograma da compra e da venda e conceitos filtráveis por tema.
- **02 · Comparativo**: tela dividida ao meio, o nosso jeito × o jeito tradicional (corretora + carteira), com placar e 9 critérios (facilidade, velocidade, a cota é sua, custo, linguagem, autorização, erro no caminho, golpe, perder o celular).
- **03 · Simulador**: compra com Pix em 10 cenários do Modo Caos e venda (normal ou com ataque simulado). Mostra cronômetro, barra de etapas, mapa do sistema, legenda "Em português simples", log técnico e resultado detalhado. Com pausa (barra de espaço) e "Pular para o fim".
- **04 · Dashboard**: indicadores, carteira por ativo, tempo de cada jornada, tempo médio por etapa e situação atual.
- **05 · Histórico**: lista filtrável com detalhes de cada operação.
- **06 · Transparência**: contratos reais na Base Sepolia (links para o Basescan), registros das transações simuladas e trilha de auditoria encadeada por hash, com verificação de integridade e simulação de adulteração.
- **07 · Sobre**: objetivo, problema, comparação com apps custodiais, tecnologias, caminho para produção e equipe.
- **Rodapé**: GitHub, link para a equipe e avisos legais.

## Antes de publicar

Edite `js/config.js`:

- `links.video`: link do pitch no YouTube (ou um `.mp4`).
- `links.app`: link público do app, se houver (mostra o botão "Abrir o app").
- `equipe`: nome, papel e GitHub de cada integrante.

## Rodar localmente

```powershell
python -m http.server 5173
# abra http://localhost:5173
```

## Publicar

Como não há build, a pasta pode ser publicada como está no GitHub Pages, Vercel, Netlify ou Cloudflare Pages.

## Como o simulador funciona

Tudo roda no navegador e fica no `localStorage`. As regras foram portadas do repositório do projeto:

- Cotação: `packages/market` (câmbio de referência R$ 5,10, 0,3% de taxa por troca, proteção de preço de 1%).
- Frase de venda e formatação pt-BR: `packages/intent-text` (`renderSell`, `textHash = keccak256(frase NFC)`).
- Webhook: assinatura HMAC-SHA256 de `timestamp + "." + corpo`, idempotência por `endToEndId`.
- `issuanceId = keccak256(txid)`. O keccak256 de `js/crypto.js` foi conferido contra vetores conhecidos e contra o pycryptodome.

Transações e blocos gerados pelo simulador são fictícios e aparecem marcados como "simulada". Só os endereços de contrato apontam para a rede de verdade.

Telas em `assets/screens/` exportadas do arquivo FigCraft do app. Fonte Inter (SIL Open Font License).
