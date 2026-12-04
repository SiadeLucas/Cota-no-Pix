# Cota no Pix

> **Carteira invisível, controle visível.** Pix → cota tokenizada em menos de 60 segundos, e uma venda que a pessoa lê em português antes de confirmar.

Hacklab Glina 2026 · Desafio 08 ("Do Pix à cota em 60 segundos"). **Tudo aqui é fictício**: dados sintéticos, Pix simulado, custódia simulada e rede de teste (Base Sepolia). Nenhum investimento real é oferecido.

## Como testar (banca)

- **Demo:** https://cota-no-pix-production.up.railway.app/
- **Site:** https://siadelucas.github.io/Cota-no-Pix/

1. Abra a demo no celular ou no computador e toque em **"Testar sem criar conta"**. Não precisa de cadastro nem de biometria.
2. **Compra:** escolha um investimento, digite o valor e toque em **"Pagar com Pix"** → **"Abrir app do banco"** → **"Pagar"**. O recibo chega com o tempo total e o botão **"Conferir registro público"**, que abre a transação real na Basescan (Base Sepolia).
3. **Venda:** em **"Ver minhas moedas"**, abra a moeda → **"Vender"** → valor → **"Revisar venda"**. Leia a frase em português e toque em **"Confirmar venda (modo visitante)"**. O Pix simulado volta em cerca de 2 segundos.

O vídeo pitch ([YouTube](https://youtu.be/FqF5i9Y9mw0)) mostra a mesma jornada no celular, com passkey real, em um take sem cortes de 22 s do primeiro toque ao recibo.

## Estrutura

| Caminho                 | O que é                                                                                                      |
| :---------------------- | :----------------------------------------------------------------------------------------------------------- |
| `apps/web`              | Web App mobile-first (Next.js + Tailwind v4, tema exportado do FigCraft)                                     |
| `apps/api`              | API: sessões WebAuthn, cobranças, webhook Pix, máquina de estados e recibos                                  |
| `apps/pix-sim`          | PSP Pix simulado (DEMO): cobranças, página do banco simulado e webhook com HMAC                              |
| `apps/issuer-worker`    | Esqueleto do serviço de emissão; hoje a compra on-chain (`settleBuy`) roda na API (`apps/api/src/issuer.ts`) |
| `apps/verifier`         | Esqueleto do verificador; hoje a conferência do evento da venda roda na API (`apps/api/src/sales.ts`)        |
| `packages/intent-text`  | Frase de autorização em português + `textHash` ("o que você lê é o que você assina")                         |
| `packages/shared-types` | Contratos de dados compartilhados                                                                            |
| `packages/contracts`    | Contratos Solidity (Foundry)                                                                                 |
| `site/`                 | Site do projeto, com simulador que roda só no navegador (HTML, CSS e JS, sem build)                          |
| `video/`                | Vídeo pitch final (`cota-no-pix-pitch.mp4`, 2:46), também no YouTube                                         |

## Como rodar

Requisitos: Node 22+, Corepack (pnpm) e Docker (para o Foundry).

```powershell
corepack enable pnpm --install-directory "$env:APPDATA\npm"   # se o pnpm não estiver no PATH
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm dev:web          # http://localhost:3000
```

Contratos (Foundry roda dentro da imagem Docker oficial):

```powershell
pnpm forge:install    # forge-std e OpenZeppelin em packages/contracts/lib (fora do git)
pnpm forge:build
pnpm forge:fmt        # formatação do Solidity
pnpm forge:test       # unitários, fuzz e invariantes
pnpm forge:test:fork  # contra a Uniswap V3 oficial num fork da Base Sepolia (RPC público)
pnpm forge:deploy:dry # simula o deploy completo do mercado (sem chave, sem gravar endereços)
```

Os dados do app (contas, pedidos e vendas) ficam em arquivos JSON em `.data/`, fora do git. O `docker-compose.yml` (`pnpm db:up`) sobe um Postgres local que o app ainda não usa.

### App completo (Pix → compra on-chain e venda → Pix na Base Sepolia)

O mercado está implantado na Base Sepolia sobre a Uniswap V3 oficial (endereços em `packages/contracts/deployments/base-sepolia.json`). Para rodar o fluxo inteiro localmente:

```powershell
pnpm keys:testnet      # uma vez: cria a chave de testnet no .env e mostra o endereço para o faucet
pnpm forge:balance     # saldo de ETH de teste do emissor
pnpm dev:pix           # PSP Pix simulado em http://localhost:4001
pnpm dev:api           # API em http://localhost:4000 (cotações e compras on-chain)
pnpm dev:web           # app em http://localhost:3000
```

O `.env` precisa de `PIX_WEBHOOK_SECRET`, `RPC_URL` e da chave criada por `keys:testnet`.

Evidência de ponta a ponta da compra (pedido → Pix → webhook → `settleBuy` → recibo) e da venda (frase em português → `OffRampRouter.sell` → conferência do evento → Pix de volta):

```powershell
node scripts/e2e-buy.mjs bitcoin 510.00
pnpm --filter @cota/api exec tsx scripts/e2e-sell.ts bitcoin 510.00     # 3º argumento "2": vende em duas partes
```

### Casos de falha testados

Nenhum deles vira sucesso silencioso (`pnpm test`; arquivos em `apps/api/src` e `apps/pix-sim/src`):

| Caso                                                 | O que acontece                                                                 | Teste                                |
| :--------------------------------------------------- | :----------------------------------------------------------------------------- | :----------------------------------- |
| Webhook repetido, inclusive 20 iguais ao mesmo tempo | Compra uma vez só; o mesmo Pix (`endToEndId`) nunca emite cotas duas vezes     | `orders.test.ts`                     |
| Assinatura do webhook inválida                       | Recusado (HMAC)                                                                | `orders.test.ts`                     |
| Valor diferente do cobrado                           | Rejeitado, nada é comprado                                                     | `orders.test.ts`                     |
| Pix vencido                                          | O banco simulado recusa o pagamento                                            | `pix-sim/src/server.test.ts`         |
| Webhook antes do pedido, ou que nunca chega          | Aceito quando o pedido existe; a API consulta o PSP e reconcilia               | `orders.test.ts`                     |
| Segundo Pix para um pedido já concluído              | Guardado para revisão, não descartado                                          | `orders.test.ts`                     |
| Rede indisponível                                    | Tenta de novo; se não volta, o pedido vai para revisão em vez de sucesso       | `orders.test.ts`                     |
| Transação revertida ou preço fora da proteção de 1%  | Pedido rejeitado, sem reenviar; na venda, nada é pago                          | `orders.test.ts`, `sales.test.ts`    |
| Reinício do servidor no meio da compra               | Retoma pedidos em `PAID` e `ISSUING`, reconciliando com a transação já enviada | `orders.test.ts`, `snapshot.test.ts` |
| Pix de volta falha depois da venda                   | Tenta de novo sem pagar duas vezes                                             | `sales.test.ts`                      |

Nos contratos, testes unitários, de fuzz e invariantes (`packages/contracts/test`) garantem, entre outros, que o mesmo `issuanceId` nunca compra duas vezes.

Resultado medido em 30/11/2026:

- **Compra:** Bitcoin, cota do fundo e Ethereum entregues em **~2 s** do pedido ao recibo (compra on-chain em ~1 s). Jornada completa no navegador, do toque em "Criar conta" ao recibo, em **37 s**. No vídeo pitch, com a conta já criada, **22 s** do primeiro toque ao recibo, em um take sem cortes.
- **Venda:** confirmada com a passkey, o Pix sai **1,6 a 2,1 s** depois da confirmação. No navegador: Minhas moedas → Bitcoin → Vender → frase → Confirmar com Face ID → "Venda concluída" (R$ 503,90, mínimo autorizado R$ 498,86).

### Conta = passkey + smart account

Não existe senha, frase de recuperação nem chave guardada no servidor:

- **Criar conta:** o celular cria uma passkey (WebAuthn, P-256, Face ID/digital). A API guarda só a chave pública e calcula o endereço de uma [Coinbase Smart Wallet v1.1](https://github.com/coinbase/smart-wallet) cuja única dona é essa passkey (factory `0xba5ed110…5842` na Base Sepolia). As compras já chegam nesse endereço.
- **Entrar:** Face ID sobre um desafio de uso único; a API confere a assinatura com a chave pública.
- **Vender:** a API monta uma operação ERC-4337 (`approve` + `OffRampRouter.sell` com o `textHash` da frase) e devolve o hash dela; a pessoa confirma com Face ID e a smart account verifica a assinatura on-chain (precompile P-256 da Base). A primeira venda também implanta a conta.
- **Gás:** a API atua como bundler e envia `EntryPoint.handleOps` (v0.6) pagando o gás; as operações têm taxa zero. Em produção, um bundler + paymaster faz esse papel sem mudar conta nem contratos.

O teste ponta a ponta usa uma passkey de software (`apps/api/src/soft-passkey.ts`), que gera exatamente os mesmos dados WebAuthn de um celular. `.data/passkeys.json` guarda só chaves públicas e endereços.

### Modo visitante (para a banca)

O edital (item 9.2-A(d)) pede acesso de teste sem criar conta. Na tela inicial, **"Testar sem criar conta"** cria uma conta nova na rede de teste cuja passkey é uma chave de software guardada pela API: a pessoa compra e vende sem biometria, e a rede confere a assinatura exatamente como confere a de um celular. Todas as telas mostram o aviso "Modo visitante: dinheiro fictício, Pix simulado e confirmação sem biometria" e o botão "Sair". Contas reais nunca são confirmadas sem a própria passkey.

Pedidos, vendas e contas ficam em `.data/` (fora do git) e sobrevivem a um reinício da API.

### Como app instalado no celular (sem barra de endereço)

O app web tem um manifest (`apps/web/app/manifest.ts`, ícones em `apps/web/public/`). No Chrome do Android, o menu **Adicionar à tela inicial → Instalar** cria o ícone "Cota no Pix", que abre o app em tela cheia, sem barra de endereço. Para o banco simulado também abrir dentro do app, sirva-o pela mesma origem:

```powershell
$env:SIMULATED_BANK_URL = "http://localhost:4001"; pnpm --filter @cota/web build   # /banco/* -> pix-sim
pnpm --filter @cota/web exec next start -p 3000
$env:PIX_PUBLIC_URL = "http://localhost:3000"; pnpm dev:api                         # o link do banco usa a origem do app
```

Sem essas variáveis, tudo funciona como antes (o banco abre em `localhost:4001`). O vídeo pitch usa esse modo no emulador (`adb reverse tcp:3000 tcp:3000`).

## Demo pública

A demo roda num único contêiner (`Dockerfile` + `scripts/start-demo.sh`): o app web fica na porta pública, e a API e o Pix simulado rodam por dentro, só no endereço local. Os três serviços rodam como processos `node` diretos e usam cerca de 250 MB de RAM, o que cabe no plano grátis do Railway (512 MB).

- **Variáveis:** `ISSUER_PRIVATE_KEY` (chave só de testnet, com apenas o papel de emissor no `OnRampRouter`) e, se quiser outro RPC, `RPC_URL` (o padrão é `https://sepolia.base.org`). O segredo do webhook é gerado a cada início.
- **Railway (`railway.json`):** o endereço público vem de `RAILWAY_PUBLIC_DOMAIN`. Um volume em `/app/.data` guarda contas, pedidos e vendas entre reinícios; sem ele, o modo visitante funciona igual.

Para testar o mesmo contêiner localmente:

```powershell
docker build -t cota-no-pix-demo .
docker run --rm -p 3100:3000 --env-file .env -e WEB_BASE_URL=http://localhost:3100 cota-no-pix-demo
```

O site (`site/`) é publicado no GitHub Pages (https://siadelucas.github.io/Cota-no-Pix/) pelo workflow `.github/workflows/pages.yml`.

## Site e vídeo

O site fica em `site/` e não precisa de build:

```powershell
python -m http.server 5173 --directory site   # http://localhost:5173
```

O vídeo pitch está no YouTube (https://youtu.be/FqF5i9Y9mw0) e em [`video/cota-no-pix-pitch.mp4`](video/cota-no-pix-pitch.mp4).

Componentes de terceiros e licenças: [THIRD_PARTY.md](THIRD_PARTY.md).

## Limitações

- **Tudo é demonstração:** Pix simulado (sem banco real), real e dólar digitais fictícios emitidos pelos nossos contratos e rede de teste (Base Sepolia).
- **Gás:** a API faz o papel de bundler (ERC-4337) e paga o gás da rede. Em produção, um bundler + paymaster de terceiros assume esse papel sem mudar a conta nem os contratos.
- **Modo visitante:** a passkey do visitante é uma chave de software guardada pela API, para a banca testar sem biometria. Contas reais só confirmam com a passkey do próprio celular.
- **Serviços separados:** `apps/issuer-worker` e `apps/verifier` são esqueletos; a compra on-chain e a conferência da venda rodam dentro da API.
- **Persistência:** contas, pedidos e vendas ficam em arquivos JSON (`.data/`), não em banco de dados.
- **Segurança da conta:** a tela "Perdi o celular" explica a recuperação pela conta Google ou iCloud. Pessoas de confiança (guardiões) e limite diário ainda não estão implementados.
- **Passkey real:** testada no emulador Android (Pixel com Google Play) e com a passkey de software dos testes de ponta a ponta.

## Uso de IA

| Ferramenta                                          | Onde foi usada                                                  | Como verificamos                                                                                                      |
| :-------------------------------------------------- | :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| Claude Code (Anthropic)                             | Apoio em código, testes, textos do app, site e roteiro do vídeo | Revisão do time, CI (lint, tipos, testes unitários, fuzz e invariantes dos contratos) e execução real na Base Sepolia |
| `edge-tts`, voz `pt-BR-FranciscaNeural` (Microsoft) | Narração do vídeo pitch                                         | Roteiro escrito e revisado pelo time; legendas conferidas com a fala                                                  |

O resto foi feito sem IA generativa: telas e quadros no FigCraft, montagem no FilmCraft, trilha sonora gerada em código e takes gravados no emulador Android.

## Segredos

Nunca no git. `.env.example` lista apenas os nomes das variáveis; valores ficam nos painéis dos provedores e no cofre do time. Chaves somente de testnet.

## Licença

MIT — ver [LICENSE](LICENSE). Fonte Inter sob SIL Open Font License.
