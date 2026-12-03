/*
 * Cota no Pix · lógica do site
 * Simulador (compra e venda), dashboard, histórico, transparência e interações da página.
 * Tudo roda no navegador; os dados ficam no localStorage.
 */
(function () {
  "use strict";

  const CFG = window.CP_CONFIG;
  const M = window.CPMarket;
  const C = window.CPCrypto;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => Math.round((a + Math.random() * (b - a)) * 10) / 10;
  const short = (h, a = 10, b = 6) => (h && h.length > a + b + 1 ? h.slice(0, a) + "…" + h.slice(-b) : h || "—");
  const fmtBrl = (v) => "R$ " + M.formatMoney(v);
  const fmtSec = (n) => n.toFixed(1).replace(".", ",") + " s";
  const fmtDate = (iso) =>
    new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STORE_KEY = "cotanopix:v1";
  // Segredo público, só do simulador: mostra como o webhook DEMO é autenticado.
  const WEBHOOK_SECRET = "segredo-publico-do-simulador-demo";
  const EXPLORER = CFG.rede.explorer;
  const OFFRAMP = CFG.contratos.find((c) => c.nome === "OffRampRouter").endereco;
  const ACCOUNT = "0x" + C.keccak256("passkey:lina@example.com").slice(-40);

  // =========================================================
  // Estado persistido
  // =========================================================
  const blank = () => ({ ops: [], holdings: {}, audit: [], e2e: [], requests: [], seeded: false, deployed: false });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && Array.isArray(s.ops) && Array.isArray(s.audit)) return Object.assign(blank(), s);
    } catch (_) { /* ignora */ }
    return blank();
  }
  let state = load();
  const save = () => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* cota cheia ou modo privado */ }
  };

  const holding = (id) => BigInt(state.holdings[id] || "0");
  const addHolding = (id, delta) => { state.holdings[id] = (holding(id) + delta).toString(); };

  // Trilha de auditoria encadeada por hash (mesma regra do contrato de dados AuditEntry).
  let auditQueue = Promise.resolve();
  function audit(actor, action, ref, payload) {
    auditQueue = auditQueue.then(async () => {
      const seq = state.audit.length + 1;
      const prevHash = seq === 1 ? "0".repeat(64) : state.audit[seq - 2].hash;
      const payloadHash = await C.sha256(JSON.stringify(payload));
      const hash = await C.sha256(prevHash + payloadHash + seq);
      state.audit.push({ seq, at: new Date().toISOString(), actor, action, ref, payload, payloadHash, prevHash, hash });
    });
    return auditQueue;
  }

  const fakeBlock = () => Math.floor((Date.now() - Date.UTC(2023, 1, 1)) / 2000);

  // =========================================================
  // Execução (cronômetro, console e tela do celular)
  // =========================================================
  // ---------- ritmo da simulação ----------
  // clock: ms reais por segundo simulado. base/perChar/max: tempo de leitura de cada linha do log.
  const SPEEDS = {
    normal: { clock: 150, base: 900, perChar: 18, max: 3600 },
  };
  const pace = { speed: "normal", paused: false, skip: false, resumeWaiters: [], stepWaiter: null };

  const untilResumed = () => (pace.paused ? new Promise((r) => pace.resumeWaiters.push(r)) : Promise.resolve());
  function releaseWaiters() {
    pace.resumeWaiters.splice(0).forEach((r) => r());
    if (pace.stepWaiter) { const r = pace.stepWaiter; pace.stepWaiter = null; r(); }
  }
  function setPaused(p) {
    pace.paused = p;
    if (!p) pace.resumeWaiters.splice(0).forEach((r) => r());
    updatePace();
  }

  /** Espera o tempo de leitura da linha. Pausável. */
  async function readPause(html, factor = 1) {
    const chars = html.replace(/<[^>]+>/g, "").length;
    let elapsed = 0;
    for (;;) {
      if (pace.skip) return;
      await untilResumed();
      const s = SPEEDS[pace.speed];
      if (elapsed >= Math.min(s.max, s.base + chars * s.perChar) * factor) return;
      await sleep(100);
      if (!pace.paused) elapsed += 100;
    }
  }

  /** Anima o cronômetro de `from` até `to` segundos simulados, respeitando pausa e velocidade. */
  async function animateClock(from, to) {
    const clock = $("#clock");
    let sim = from;
    let last = performance.now();
    while (sim < to && !pace.skip) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (pace.paused) continue;
      sim = Math.min(to, sim + dt / SPEEDS[pace.speed].clock);
      clock.textContent = fmtSec(sim);
    }
    clock.textContent = fmtSec(to);
  }

  /*
   * Uma execução. log/screen/state/wait entram numa fila: o motor calcula tudo na hora,
   * e a tela mostra uma coisa de cada vez, no ritmo escolhido.
   */
  class Run {
    constructor(animated) {
      this.t = 0;
      this.animated = animated;
      this.events = [];
      this.q = Promise.resolve();
    }
    enqueue(fn) {
      if (!this.animated) return this.q;
      this.q = this.q.then(fn);
      return this.q;
    }
    wait(sec) {
      const from = this.t;
      this.t = Math.round((this.t + sec) * 10) / 10;
      const to = this.t;
      return this.enqueue(() => animateClock(from, to));
    }
    log(who, msg, level = "") {
      const t = this.t;
      this.events.push({ t, who, msg, level });
      this.enqueue(async () => {
        const log = $("#log");
        const prev = $(".is-current", log);
        if (prev) prev.classList.remove("is-current");
        const li = document.createElement("li");
        li.className = "is-current" + (level ? " log--" + level : "");
        li.innerHTML = `<span class="t">${fmtSec(t)}</span><span><span class="who who--${who}">${WHO[who]}</span> ${msg}</span>`;
        log.appendChild(li);
        log.scrollTop = log.scrollHeight;
        moveActor(who, level);
        await readPause(msg);
      });
    }
    /** Etapas da jornada mostradas na barra acima do celular. */
    phases(labels) {
      this.phaseIdx = -1;
      this.phaseStart = this.t;
      this.enqueue(() => renderPhases(labels));
    }
    phase(i) {
      const prev = this.phaseIdx;
      const dur = this.t - this.phaseStart;
      this.phaseIdx = i;
      this.phaseStart = this.t;
      this.enqueue(() => setPhase(i, prev, dur));
    }
    endPhases(outcome) {
      const dur = this.t - this.phaseStart;
      this.enqueue(() => closePhases(outcome, dur));
    }
    /** Legenda em português simples, sem termos técnicos. */
    say(text) {
      this.enqueue(async () => {
        setCaption(text);
        await readPause(text, 0.5);
      });
    }
    screen(html) {
      this.enqueue(() => { $("#simScreen").innerHTML = `<div class="ui-banner">Demonstração: dinheiro fictício, Pix simulado e rede de teste</div>${html}`; });
    }
    state(label, kind = "run") {
      this.enqueue(() => {
        const pill = $("#statePill");
        pill.textContent = label;
        pill.className = "state-pill is-" + kind;
      });
    }
    idle() {
      return this.q;
    }
  }
  // ---------- barra de etapas, legenda e mapa do sistema ----------
  const BUY_PHASES = ["Entrar", "Escolher", "Valor", "Pagar", "Confirmação", "Recibo"];
  const SELL_PHASES = ["Ler a frase", "Confirmar", "Rede", "Conferência", "Pix"];

  function renderPhases(labels) {
    $("#phases").innerHTML = labels.map((l, i) => `<li><span class="ph__n">${i + 1}</span><span class="ph__l">${l}</span><small class="ph__t"></small></li>`).join("");
  }
  function setPhase(i, prev, dur) {
    const items = $$("#phases li");
    if (prev >= 0 && items[prev]) $(".ph__t", items[prev]).textContent = dur >= 0.05 ? fmtSec(dur) : "";
    // Enquanto o pedido não tem estado (antes da cobrança), o selo mostra a etapa.
    const pill = $("#statePill");
    if (items[i] && pill.classList.contains("is-run") && !/^[A-Z_]+$/.test(pill.textContent)) pill.textContent = $(".ph__l", items[i]).textContent;
    items.forEach((li, k) => {
      li.classList.toggle("is-done", k < i);
      li.classList.toggle("is-now", k === i);
    });
  }
  function closePhases(outcome, dur) {
    const now = $("#phases li.is-now");
    if (!now) return;
    $(".ph__t", now).textContent = dur >= 0.05 ? fmtSec(dur) : "";
    now.classList.remove("is-now");
    now.classList.add(outcome === "ok" ? "is-done" : outcome === "warn" ? "is-warn" : "is-fail");
  }
  function setCaption(text) {
    const p = $("#captionText");
    p.classList.remove("is-in");
    void p.offsetWidth; // reinicia a animação
    p.textContent = text;
    p.classList.add("is-in");
  }
  const ACTOR_OF = { app: "app", pix: "pix", api: "api", worker: "api", chain: "chain", ver: "ver" };
  const ACTORS = ["app", "pix", "api", "chain", "ver"];
  function moveActor(who, level) {
    const key = ACTOR_OF[who] || "api";
    const idx = ACTORS.indexOf(key);
    const map = $("#actors");
    map.style.setProperty("--ax", idx);
    map.classList.add("is-live");
    $$(".actor", map).forEach((a) => {
      const on = a.dataset.who === key;
      a.classList.toggle("is-on", on);
      if (on) {
        a.classList.add("is-used");
        a.classList.toggle("is-bad", level === "bad");
        a.classList.toggle("is-ok", level === "ok");
      }
    });
  }
  function resetActors() {
    const map = $("#actors");
    map.classList.remove("is-live");
    $$(".actor", map).forEach((a) => a.classList.remove("is-on", "is-used", "is-bad", "is-ok"));
  }

  const WHO = { app: "[celular]", pix: "[pix-sim]", api: "[api]", worker: "[worker]", chain: "[rede]", ver: "[verificador]" };

  // ---------- telas simuladas do app ----------
  function qrSvg(seed) {
    const n = 21;
    let bits = "";
    for (let i = 0; i < 8; i++) bits += C.keccak256(seed + i).slice(2);
    let rects = "";
    const finder = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let on;
        if (finder(x, y)) {
          const fx = x >= n - 7 ? x - (n - 7) : x;
          const fy = y >= n - 7 ? y - (n - 7) : y;
          on = fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4);
        } else {
          on = parseInt(bits[(y * n + x) % bits.length], 16) % 2 === 0;
        }
        if (on) rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
      }
    }
    return `<svg class="ui-qr" viewBox="0 0 ${n} ${n}" fill="#1c1b19" aria-hidden="true">${rects}</svg>`;
  }

  const UI = {
    face: (title, sub) => `<div class="ui-face">◉</div><p class="ui-title" style="text-align:center">${title}</p><p class="ui-muted" style="text-align:center">${sub}</p>`,
    list: (asset) => `<p class="ui-title">Escolha onde investir</p>${M.ASSETS.map((a) => `<div class="ui-row" style="${a.id === asset.id ? "font-weight:700;color:#8c5a3c" : ""}"><span>${esc(a.name)}</span><b>${a.id === asset.id ? "✓" : ""}</b></div>`).join("")}`,
    value: (asset, q) => `<p class="ui-muted">${esc(asset.name)}</p><p class="ui-title">Quanto você quer investir?</p><p class="ui-big">${fmtBrl(q.brlIn)}</p><p class="ui-muted">Você recebe cerca de <b>${esc(M.formatHolding(asset, q.amountOut))}</b>.</p><div class="ui-box">Se o preço mudar mais de 1% até o Pix cair, nada é comprado e o valor volta para você.</div><div class="ui-btn">Continuar</div>`,
    pix: (brl, txid) => `<p class="ui-title">Pague com Pix</p><p class="ui-muted">Valor</p><p class="ui-big">${fmtBrl(brl)}</p>${qrSvg(txid)}<div class="ui-box"><b>Pix copia e cola</b><span class="mono" style="font-size:10px">${esc(txid)}</span></div><div class="ui-btn">Abrir o app do banco</div>`,
    bank: (brl) => `<p class="ui-muted">Banco Ipê (simulado)</p><p class="ui-title">Pagar ${fmtBrl(brl)} para Cota no Pix DEMO?</p><div class="ui-rows"><div class="ui-row"><span>Destino</span><b>Cota no Pix DEMO</b></div><div class="ui-row"><span>Tipo</span><b>Pix</b></div></div><div class="ui-btn">Pagar</div>`,
    progress: (asset, stage, extra = "") => {
      const labels = ["Confirmando pagamento", asset.kind === "fund" ? "Cotas a caminho" : `Comprando ${asset.name}`, "Pronto"];
      return `<p class="ui-title">Quase lá</p><ul class="ui-steps">${labels.map((l, i) => `<li class="${i < stage ? "is-done" : i === stage ? "is-now" : ""}"><i>${i < stage ? "✓" : ""}</i>${l}</li>`).join("")}</ul>${extra}`;
    },
    receipt: (op, asset) => `<div class="ui-alert ui-alert--ok">✓ Pronto! Você recebeu ${esc(M.formatHolding(asset, op.amountOut))}.</div><div class="ui-rows"><div class="ui-row"><span>Você pagou</span><b>${fmtBrl(op.brl)}</b></div><div class="ui-row"><span>Você recebeu</span><b>${esc(M.formatHolding(asset, op.amountOut))}</b></div><div class="ui-row"><span>Câmbio usado</span><b>R$ 5,10 por US$ 1</b></div><div class="ui-row"><span>Comprovante</span><b>${op.id}</b></div></div><div class="ui-box"><b>Tudo em ${Math.round(op.totalSeconds)} segundos</b></div><div class="ui-btn ui-btn--ghost">Conferir registro público</div><div class="ui-btn" style="margin-top:8px">Ver minhas cotas</div>`,
    fail: (kind, title, msg) => `<div class="ui-alert ui-alert--${kind}"><b>${title}</b></div><p class="ui-muted" style="font-size:13px;color:#1c1b19">${msg}</p><div class="ui-btn">Voltar ao início</div>`,
    sellConfirm: (text) => `<p class="ui-title">Confira antes de confirmar</p><div class="ui-box" style="border:1.5px solid #a66d4b;font-size:12.5px"><span class="ui-muted">Frase de autorização</span><br>${esc(text)}</div><p class="ui-muted" style="margin-top:8px">Só você pode confirmar. Ninguém da equipe consegue fazer isso por você.</p><div class="ui-btn">Confirmar com Face ID</div>`,
    sellProgress: (stage) => `<p class="ui-title">Venda em andamento</p><ul class="ui-steps">${["Venda confirmada", "Conferindo a autorização", "Pix enviado"].map((l, i) => `<li class="${i < stage ? "is-done" : i === stage ? "is-now" : ""}"><i>${i < stage ? "✓" : ""}</i>${l}</li>`).join("")}</ul>`,
    sellDone: (op) => `<div class="ui-alert ui-alert--ok">✓ Venda concluída</div><div class="ui-rows"><div class="ui-row"><span>Você vendeu</span><b>${esc(M.formatHolding(M.getAsset(op.assetId), op.amount))}</b></div><div class="ui-row"><span>Pix recebido</span><b>${fmtBrl(op.brl)}</b></div><div class="ui-row"><span>Mínimo autorizado</span><b>${fmtBrl(op.minBrl)}</b></div><div class="ui-row"><span>Comprovante</span><b>${op.id}</b></div></div><div class="ui-btn">Ver minhas moedas</div>`,
  };

  // =========================================================
  // Cenários do Modo Caos (docs: 3. Pix Simulado & Emissão, seção 6)
  // =========================================================
  const SCENARIOS = [
    { id: "normal", label: "Tudo certo", hint: "Jornada normal: Pix confirmado, compra na rede e recibo.", expected: "1 emissão e 1 recibo" },
    { id: "repetido", label: "Webhook repetido", hint: "O banco reenvia o mesmo aviso de pagamento (mesmo endToEndId).", expected: "200 com o estado atual; 1 emissão" },
    { id: "rajada", label: "50 webhooks ao mesmo tempo", hint: "Rajada concorrente do mesmo aviso.", expected: "1 emissão, 1 recibo" },
    { id: "divergente", label: "Valor divergente", hint: "O Pix chega com 2% a menos que a cobrança.", expected: "REJECTED + estorno simulado; 0 cotas" },
    { id: "assinatura", label: "Webhook falso (assinatura inválida)", hint: "Alguém tenta confirmar o pagamento com um HMAC errado.", expected: "401; nada muda" },
    { id: "vencido", label: "Pagamento vencido", hint: "A pessoa paga depois dos 600 s de validade da cobrança.", expected: "EXPIRED + estorno simulado" },
    { id: "rede", label: "Rede fora do ar", hint: "O nó da rede não responde durante a emissão.", expected: "Fica em ISSUING com 'pagamento garantido'; ao voltar, 1 emissão" },
    { id: "reinicio", label: "Reinício no meio", hint: "O worker cai depois de enviar a compra e antes da resposta.", expected: "Reconcilia por issued(issuanceId); 1 emissão" },
    { id: "preco", label: "Preço mudou mais de 1%", hint: "A cotação piora antes da compra on-chain.", expected: "Revert da transação; REJECTED + estorno; 0 cotas" },
    { id: "naoelegivel", label: "Conta não elegível", hint: "A rede recusa a emissão para essa conta.", expected: "NEEDS_REVIEW; nunca vira 'pronto'" },
  ];
  const scenarioOf = (id) => SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];

  // =========================================================
  // Motor da compra
  // =========================================================
  async function runBuy({ assetId, brl, scenario }, run) {
    const asset = M.getAsset(assetId);
    const q = M.buyQuote(asset, brl);
    const op = {
      id: "CP-" + C.randomAlnum(8), type: "compra", assetId, brl, createdAt: new Date().toISOString(), scenario,
      account: ACCOUNT, quote: { usd: q.usd, minOut: q.minOut, priceBrl: q.priceBrl, amountOut: q.amountOut }, amountOut: "0", emissions: 0,
      deliveries: 0, accepted: 0, deduped: 0, timings: [], states: [],
    };
    const setState = (s, kind) => { op.state = s; op.states.push(s); run.state(s, kind); };
    const routeTxt = asset.route.join(" → ");

    // 1. Entrar
    run.phases(BUY_PHASES);
    run.phase(0);
    run.state("Entrando", "run");
    run.say("A pessoa toca em “Já tenho conta” e olha para o celular. O Face ID libera a chave guardada no chip, e o sistema confere que é ela mesma. Nenhuma senha é digitada.");
    run.screen(UI.face("Entrar com Face ID", "Use o rosto para entrar na sua conta."));
    run.log("app", "Toque em \"Já tenho conta\" · cronômetro iniciado");
    run.log("app", "navigator.credentials.get() · passkey P-256 assina o desafio de uso único");
    let t0 = run.t;
    await run.wait(rnd(5.5, 7.5));
    run.log("api", `assinatura conferida com a chave pública · sessão criada · conta ${short(ACCOUNT)}`, "ok");
    op.timings.push({ label: "Entrar", seconds: run.t - t0 });

    // 2. Escolher
    run.phase(1);
    run.say(asset.kind === "fund"
      ? "Ela escolhe a Cota Fundo Global, que aparece em destaque. As moedas vêm abaixo, em ordem alfabética e sem recomendação."
      : `Ela escolhe ${asset.name}. As moedas aparecem em ordem alfabética, sem recomendação: o app explica e executa, não indica.`);
    t0 = run.t;
    run.screen(UI.list(asset));
    await run.wait(rnd(4, 6.5));
    run.log("app", `ativo escolhido: ${esc(asset.name)} · rota ${routeTxt}`);
    op.timings.push({ label: "Escolher", seconds: run.t - t0 });

    // 3. Valor
    run.phase(2);
    run.say(`Ela digita ${fmtBrl(brl)} e já vê quanto vai receber. Se o preço piorar mais de 1% até o Pix cair, nada é comprado e o dinheiro volta.`);
    t0 = run.t;
    run.screen(UI.value(asset, q));
    run.log("api", `GET /quote → QuoterV2: ${fmtBrl(q.brlIn)} → ${esc(M.formatHolding(asset, q.amountOut))} (0,3% por troca)`);
    run.log("api", `proteção de preço: minOut = ${esc(M.formatHolding(asset, q.minOut))} (cotação − 1%)`);
    await run.wait(rnd(5.5, 8));
    op.timings.push({ label: "Valor", seconds: run.t - t0 });

    // 4. Pagar
    run.phase(3);
    run.say("O sistema cria uma cobrança Pix de demonstração. Ela abre o banco simulado e paga, como faria com qualquer Pix.");
    t0 = run.t;
    op.txid = "DEMO" + C.randomAlnum(28);
    op.issuanceId = C.keccak256(op.txid);
    run.log("pix", `PUT /cob/${op.txid} · ${fmtBrl(brl)} · vence em 600 s`);
    setState("CREATED");
    run.log("api", `pedido ${op.id} criado · issuanceId = keccak256(txid) = ${short(op.issuanceId)}`);
    audit("api", "CHARGE_CREATED", op.id, { txid: op.txid, valor: brl, issuanceId: op.issuanceId });
    run.screen(UI.pix(brl, op.txid));
    await run.wait(rnd(3, 4));
    run.screen(UI.bank(brl));
    if (scenario === "vencido") {
      run.log("app", "a pessoa só volta para pagar 11 minutos depois", "warn");
    }
    await run.wait(rnd(7, 9.5));
    const now = new Date();
    const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 12);
    op.e2e = "E99999008" + stamp + C.randomAlnum(11);
    let paid = brl;
    if (scenario === "divergente") paid = M.formatUnits((M.parseUnits(brl, 2) * 98n) / 100n, 2);
    op.paidBrl = paid;
    run.log("pix", `POST /banco/${short(op.txid, 8, 4)}/pagar → endToEndId ${op.e2e}`);
    op.timings.push({ label: "Pagar", seconds: run.t - t0 });

    // 5. Webhook
    run.phase(4);
    run.say("O banco avisa que o Pix foi pago. Antes de acreditar, o sistema confere a assinatura do aviso, para ter certeza de que ele veio mesmo do banco.");
    t0 = run.t;
    run.screen(UI.progress(asset, 0));
    const ts = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ pix: [{ endToEndId: op.e2e, txid: op.txid, valor: paid, horario: now.toISOString() }] });
    const secret = scenario === "assinatura" ? "segredo-que-o-atacante-chutou" : WEBHOOK_SECRET;
    op.signature = await C.hmacSha256(secret, ts + "." + body);
    const expectedSig = await C.hmacSha256(WEBHOOK_SECRET, ts + "." + body);
    run.log("pix", `webhook → POST /webhooks/pix · x-demo-timestamp ${ts} · x-demo-signature ${short(op.signature, 12, 4)}`);
    await run.wait(rnd(0.3, 0.6));

    if (op.signature !== expectedSig) {
      op.deliveries = 1;
      run.say("O aviso veio com uma assinatura falsa. O sistema recusa e nada muda: nenhuma cota é criada a partir de um aviso que não veio do banco.");
      run.log("api", "HMAC-SHA256(segredo, timestamp + \".\" + corpo) não confere → 401 · nenhum estado muda", "bad");
      audit("api", "WEBHOOK_REJECTED_401", op.id, { e2e: op.e2e, motivo: "assinatura inválida" });
      await run.wait(rnd(2, 3));
      run.log("api", "pedido continua CREATED · nenhuma cota criada", "warn");
      run.screen(UI.fail("warn", "Ainda não recebemos a confirmação do seu Pix", "Nenhuma cota foi criada. Se você pagou, o valor aparece aqui assim que o banco confirmar."));
      op.timings.push({ label: "Confirmação", seconds: run.t - t0 });
      return finish(op, run, "bad", "Webhook falso recusado com 401. O pedido continua CREATED e nenhuma cota foi criada.");
    }
    run.log("api", "HMAC-SHA256 confere · |agora − timestamp| ≤ 300 s", "ok");

    // idempotência: INSERT INTO pix_events ... ON CONFLICT (end_to_end_id) DO NOTHING
    const deliveries = scenario === "rajada" ? 50 : 1;
    const process = async () => {
      await Promise.resolve();
      if (state.e2e.includes(op.e2e)) { op.deduped++; return "dup"; }
      state.e2e.push(op.e2e);
      op.accepted++;
      return "new";
    };
    const outcomes = await Promise.all(Array.from({ length: deliveries }, process));
    op.deliveries += deliveries;
    if (deliveries > 1) {
      run.say("O mesmo aviso chegou 50 vezes ao mesmo tempo. Cada Pix tem um identificador único, então só a primeira entrega conta; as outras recebem a resposta já registrada.");
      run.log("pix", `${deliveries} entregas simultâneas do mesmo aviso`, "warn");
      run.log("api", `INSERT … ON CONFLICT (end_to_end_id) DO NOTHING → ${outcomes.filter((o) => o === "new").length} aceita, ${op.deduped} devolvem 200 com o estado já registrado`, "ok");
      audit("api", "WEBHOOK_DEDUPED", op.id, { e2e: op.e2e, entregas: deliveries, aceitas: 1 });
    } else {
      run.log("api", "INSERT INTO pix_events (end_to_end_id) → 1 linha · SELECT … FOR UPDATE no pedido");
    }

    if (scenario === "vencido") {
      run.say("O pagamento chegou depois do prazo de 10 minutos. O pedido vence e o dinheiro é devolvido. Nada é comprado.");
      setState("EXPIRED", "bad");
      run.log("api", "cobrança venceu há 60 s (validade de 600 s) → EXPIRED", "bad");
      run.log("pix", `estorno simulado: ${fmtBrl(paid)} devolvido à conta de origem`, "warn");
      audit("api", "ORDER_EXPIRED", op.id, { e2e: op.e2e, valor: paid, estorno: true });
      await run.wait(rnd(1, 1.5));
      run.screen(UI.fail("bad", "Este Pix venceu", `O pagamento chegou depois do prazo. Devolvemos ${fmtBrl(paid)} para a sua conta. Nenhuma cota foi criada.`));
      op.timings.push({ label: "Confirmação", seconds: run.t - t0 });
      return finish(op, run, "bad", "Pagamento após o vencimento: pedido EXPIRED, estorno simulado e 0 cotas.");
    }
    if (paid !== brl) {
      run.say("O valor pago é diferente do valor da cobrança. Em vez de comprar um valor errado, o pedido é recusado e o dinheiro é devolvido.");
      setState("REJECTED", "bad");
      run.log("api", `valor recebido ${fmtBrl(paid)} ≠ cobrança ${fmtBrl(brl)} → REJECTED`, "bad");
      run.log("pix", `estorno simulado: ${fmtBrl(paid)} devolvido`, "warn");
      audit("api", "ORDER_REJECTED", op.id, { e2e: op.e2e, valor: paid, esperado: brl, estorno: true });
      await run.wait(rnd(1, 1.5));
      run.screen(UI.fail("bad", "O valor do Pix não confere", `Recebemos ${fmtBrl(paid)}, mas a cobrança era de ${fmtBrl(brl)}. Devolvemos o valor. Nenhuma cota foi criada.`));
      op.timings.push({ label: "Confirmação", seconds: run.t - t0 });
      return finish(op, run, "bad", "Valor divergente: pedido REJECTED, estorno simulado e 0 cotas.");
    }

    setState("PAID");
    run.say("Pagamento confirmado e gravado antes de qualquer outra coisa. Só agora a compra é enviada para a rede.");
    run.log("api", "UPDATE orders SET state='PAID' + INSERT INTO outbox (MINT) · COMMIT → 200");
    audit("api", "WEBHOOK_ACCEPTED", op.id, { e2e: op.e2e, txid: op.txid, valor: paid });
    await run.wait(rnd(0.2, 0.4));

    // 6. Emissão on-chain
    setState("ISSUING");
    run.say(asset.kind === "fund"
      ? "Numa única transação, o Pix vira real digital, é trocado por dólar digital e vira cota na conta dela. Se algo der errado no meio, nada acontece. O gás é pago por nós."
      : `Numa única transação, o Pix vira real digital, é trocado por ${asset.name} e entregue na conta dela. Se algo der errado no meio, nada acontece. O gás é pago por nós.`);
    run.screen(UI.progress(asset, 1));
    run.log("worker", "outbox: job travado com FOR UPDATE SKIP LOCKED");
    run.log("worker", "OnRampRouter.issued(issuanceId)? false → envia a compra");
    op.txHash = C.keccak256(op.issuanceId + ":" + C.randomHex(8));

    if (scenario === "rede") {
      run.say("A rede não respondeu. O pedido fica guardado e a pessoa vê “seu pagamento está garantido”. Quando a rede volta, o sistema confere se a compra já tinha acontecido antes de tentar de novo.");
      run.log("worker", "settleBuy enviado → nó da rede sem resposta (timeout de 20 s) · tentativa 1/5", "warn");
      run.screen(UI.progress(asset, 1, `<div class="ui-alert ui-alert--warn">Seu pagamento está garantido. ${asset.kind === "fund" ? "As cotas estão" : "A compra está"} a caminho.</div>`));
      audit("worker", "ISSUE_RETRY", op.id, { issuanceId: op.issuanceId, tentativa: 1 });
      await run.wait(rnd(7, 10));
      run.log("worker", "rede voltou · reconcilia antes de reenviar: issued(issuanceId)? false");
      run.log("worker", "reenvia com o MESMO issuanceId · tentativa 2/5");
    }
    if (scenario === "reinicio") {
      run.say("O sistema caiu logo depois de enviar a compra. Ao voltar, ele pergunta à rede se aquele Pix já foi usado. Já foi, então não compra de novo.");
      run.log("chain", `settleBuy enviado · tx ${short(op.txHash)}`);
      run.log("worker", "processo encerrado antes da resposta (queda simulada)", "warn");
      await run.wait(rnd(3, 4.5));
      run.log("worker", "reiniciado · reconcilia antes de reenviar: issued(issuanceId)? true", "ok");
      run.log("worker", "lê o evento Bought da transação já confirmada · nenhum reenvio");
    }
    if (scenario === "preco") {
      run.say("O preço piorou mais de 1% antes da compra. A transação inteira é desfeita, nada é comprado e o dinheiro volta para a pessoa.");
      const worse = M.formatUnits((M.parseUnits(q.amountOut, asset.decimals) * 985n) / 1000n, asset.decimals);
      run.log("chain", `settleBuy · exactInput devolveria ${esc(M.formatHolding(asset, worse))} < minOut ${esc(M.formatHolding(asset, q.minOut))}`, "bad");
      run.log("chain", "revert: a transação inteira é desfeita (nem BRLx, nem troca, nem entrega)", "bad");
      await run.wait(rnd(1, 1.6));
      setState("REJECTED", "bad");
      run.log("api", `REJECTED · estorno simulado de ${fmtBrl(brl)}`, "warn");
      audit("worker", "BUY_REVERTED", op.id, { issuanceId: op.issuanceId, motivo: "amountOut < minOut" });
      run.screen(UI.fail("bad", "O preço mudou mais de 1%", `Para te proteger, nada foi comprado. Devolvemos ${fmtBrl(brl)} para a sua conta.`));
      op.revert = "amountOut < minOut";
      op.timings.push({ label: "Confirmação", seconds: run.t - t0 });
      return finish(op, run, "bad", "Proteção de preço acionada: a compra reverteu inteira, pedido REJECTED e estorno simulado.");
    }
    if (scenario === "naoelegivel") {
      run.say("A rede recusou entregar para essa conta. O pedido vai para a revisão de uma pessoa da equipe, e a tela de sucesso nunca aparece.");
      run.log("chain", `revert NotEligible(${short(ACCOUNT)})`, "bad");
      run.log("worker", "erro definitivo (não adianta repetir) → NEEDS_REVIEW · alerta no painel do operador", "warn");
      await run.wait(rnd(1.5, 2.5));
      setState("NEEDS_REVIEW", "warn");
      audit("worker", "NEEDS_REVIEW", op.id, { issuanceId: op.issuanceId, motivo: "NotEligible" });
      run.screen(UI.fail("warn", "Estamos conferindo o seu pedido", "Seu pagamento está garantido. Uma pessoa da equipe vai analisar e avisar você. Nada foi comprado ainda."));
      op.revert = "NotEligible";
      op.timings.push({ label: "Confirmação", seconds: run.t - t0 });
      return finish(op, run, "warn", "Conta não elegível: a rede recusou, o pedido foi para NEEDS_REVIEW e a tela de sucesso nunca apareceu.");
    }

    if (scenario !== "reinicio") {
      run.log("chain", `settleBuy(issuanceId, conta, ${asset.symbol}, ${M.formatMoney(brl)}, minOut) · tx ${short(op.txHash)}`);
    }
    run.log("chain", `BRLx emitido: ${M.formatMoney(brl)} (real digital lastreado na custódia simulada)`);
    if (asset.kind === "fund") {
      run.log("chain", `BRLx → USDx na Uniswap V3 · FundShares.subscribe(conta, US$ ${M.formatMoney(M.formatUnits(M.parseUnits(q.usd, 2), 2))}) ao valor do dia US$ 10,20`);
    } else {
      run.log("chain", `exactInput ${routeTxt} via SwapRouter02 (Uniswap oficial)`);
    }
    await run.wait(rnd(1.1, 2));
    op.block = fakeBlock();
    op.amountOut = q.amountOut;
    op.emissions = 1;
    run.log("chain", `Bought(issuanceId, conta, ${asset.symbol}, ${M.formatMoney(brl)}, ${esc(M.formatAssetAmount(q.amountOut))}) · bloco ${op.block} · gás pago pelo emissor`, "ok");
    setState("ISSUED");
    audit("worker", "BUY_SETTLED", op.id, { issuanceId: op.issuanceId, tx: op.txHash, bloco: op.block, ativo: asset.symbol, quantidade: q.amountOut });
    run.screen(UI.progress(asset, 2));
    await run.wait(0.3);
    addHolding(assetId, M.parseUnits(q.amountOut, asset.decimals));
    run.phase(5);
    setState("RECEIPT_READY", "ok");
    run.log("api", "recibo gerado → RECEIPT_READY · só agora a tela de sucesso aparece", "ok");
    audit("api", "RECEIPT_READY", op.id, { valor: brl, quantidade: q.amountOut, ativo: asset.symbol });
    op.timings.push({ label: "Confirmação", seconds: Math.round((run.t - t0) * 10) / 10 });
    op.totalSeconds = run.t;
    run.screen(UI.receipt(op, asset));
    run.say(`Pronto. O recibo mostra o que foi pago, o que foi recebido e onde conferir no registro público. Do primeiro toque ao recibo: ${fmtSec(run.t)}.`);
    run.log("app", `recibo na tela · cronômetro parado em ${fmtSec(run.t)}`, "ok");

    if (scenario === "repetido") {
      await run.wait(0.8);
      run.say("O banco reenviou o mesmo aviso depois do recibo. Como aquele Pix já foi processado, nada é comprado de novo.");
      run.log("pix", "o banco reenvia o mesmo aviso (endToEndId igual)", "warn");
      const again = await process();
      op.deliveries += 1;
      run.log("api", `INSERT … ON CONFLICT DO NOTHING → 0 linhas · ${again === "dup" ? "200 com o estado RECEIPT_READY" : "?"} · nenhuma nova emissão`, "ok");
      audit("api", "WEBHOOK_DEDUPED", op.id, { e2e: op.e2e, entregas: 2, aceitas: 1 });
    }
    const msg =
      scenario === "rede" ? "A rede caiu durante a emissão. O pedido ficou em ISSUING, reconciliou ao voltar e emitiu uma única vez."
      : scenario === "reinicio" ? "O worker caiu depois de enviar a compra. Ao reiniciar, reconciliou por issued(issuanceId) e não reenviou."
      : scenario === "repetido" ? "O aviso de pagamento chegou duas vezes e a compra aconteceu uma vez só."
      : scenario === "rajada" ? "50 avisos simultâneos geraram uma única emissão e um único recibo."
      : "Pix confirmado, compra feita na rede em uma transação e recibo na tela.";
    return finish(op, run, "ok", msg, true);
  }

  // =========================================================
  // Motor da venda
  // =========================================================
  function prepareSell(assetId, amount) {
    const asset = M.getAsset(assetId);
    const q = M.sellQuote(asset, amount);
    const deadlineUnix = Math.floor(Date.now() / 1000) + 600;
    const deadlineHHmm = M.formatDeadline(deadlineUnix);
    const params = { amount, assetName: asset.name, kind: asset.kind, minBrl: q.minBrl, deadlineHHmm };
    const text = M.renderSell(params);
    return { asset, q, deadlineUnix, params, text, textHash: C.keccak256(text.normalize("NFC")) };
  }

  async function runSell({ assetId, amount, tamper }, run) {
    const prep = prepareSell(assetId, amount);
    const { asset, q } = prep;
    const op = {
      id: "CP-" + C.randomAlnum(8), type: "venda", assetId, amount, brl: "0", minBrl: q.minBrl, quoteBrl: q.brl,
      createdAt: new Date().toISOString(), scenario: tamper ? "frase-adulterada" : "normal", account: ACCOUNT,
      text: prep.text, textHash: prep.textHash, timings: [], states: [], emissions: 0, deliveries: 0, deduped: 0,
    };
    const setState = (s, kind) => { op.state = s; op.states.push(s); run.state(s, kind); };

    run.phases(SELL_PHASES);
    run.phase(0);
    run.state("Confirmando", "run");
    run.screen(UI.sellConfirm(prep.text));
    run.say("O app escreve em português exatamente o que vai acontecer: quanto ela vende, o mínimo que recebe e até quando vale. Um resumo dessa frase vai junto da operação.");
    run.log("app", `frase gerada por renderSell() · textHash = keccak256(frase) = ${short(prep.textHash)}`);
    let t0 = run.t;
    await run.wait(rnd(1.5, 2.5));
    run.phase(1);
    run.screen(UI.face("Confirmar com Face ID", "Autorize exatamente o que você leu."));
    run.say("Ela confirma com o rosto. A chave do celular assina a operação inteira, com o resumo da frase dentro.");
    run.log("api", "monta a operação ERC-4337: approve + OffRampRouter.sell(…, textHash, deadline) e devolve o hash");
    run.log("app", "Face ID → a passkey assina o hash da operação inteira");
    await run.wait(rnd(1.5, 2.5));
    op.timings.push({ label: "Confirmar", seconds: Math.round((run.t - t0) * 10) / 10 });

    // Parâmetros que vão para a rede. No ataque, o servidor troca o mínimo e mantém o textHash da frase exibida.
    const onchainMin = tamper ? "0.01" : q.minBrl;
    if (tamper) {
      run.say("Aqui simulamos um servidor desonesto: ele troca o mínimo para R$ 0,01, mas o resumo da frase que ela leu continua o mesmo.");
      run.log("api", "⚠ servidor malicioso troca minBrlOut para R$ 0,01 e mantém o textHash da frase exibida", "warn");
      audit("api", "TAMPER_ATTEMPT", op.id, { minExibido: q.minBrl, minEnviado: onchainMin });
    }

    t0 = run.t;
    run.phase(2);
    setState("REQUESTED");
    run.say("A conta dela na rede confere a assinatura e executa a venda. O gás é pago por nós.");
    run.screen(UI.sellProgress(1));
    run.log("api", "bundler: EntryPoint.handleOps (v0.6) · gás pago por nós · taxa zero");
    if (!state.deployed) {
      run.log("chain", "primeira venda: a smart account da pessoa é implantada agora");
      state.deployed = true;
    }
    run.log("chain", "smart account confere a assinatura P-256 (precompile da Base)", "ok");
    op.txHash = C.keccak256(prep.textHash + ":" + C.randomHex(8));
    op.requestId = C.keccak256(op.txHash + ":0");
    await run.wait(rnd(0.8, 1.2));
    op.block = fakeBlock();
    run.log("chain", `OffRampRouter.sell(${asset.symbol}, ${esc(M.formatAssetAmount(amount))}, ${M.formatMoney(onchainMin)}, textHash, ${prep.params.deadlineHHmm}) · tx ${short(op.txHash)} · bloco ${op.block}`);
    run.log("chain", `SellRequested(requestId ${short(op.requestId)}, conta, ${asset.symbol}, …, textHash)`);

    // Verificador: regras V1–V7, re-renderizando a frase a partir dos parâmetros da rede.
    const rerender = M.renderSell(Object.assign({}, prep.params, { minBrl: onchainMin }));
    const rerenderHash = C.keccak256(rerender.normalize("NFC"));
    const nowUnix = Math.floor(Date.now() / 1000);
    const already = state.requests.includes(op.requestId);
    const checks = [
      { id: "V1", title: "Evento vem do OffRampRouter oficial", detail: `${short(OFFRAMP)} · chainId ${CFG.rede.chainId}`, ok: true },
      { id: "V2", title: "Cotista certo", detail: "a chamada partiu da smart account cuja única dona é a passkey dela", ok: true },
      { id: "V3", title: "Conta elegível", detail: "elegível no bloco do pedido", ok: true },
      { id: "V4", title: "Dentro do prazo", detail: `válido até ${prep.params.deadlineHHmm}`, ok: nowUnix <= prep.deadlineUnix },
      { id: "V5", title: "Pedido ainda não pago", detail: "requestId sem ordem de pagamento anterior", ok: !already },
      { id: "V6", title: "A frase confere", detail: `keccak256(renderSell(parâmetros da rede)) = ${short(rerenderHash)} · assinado = ${short(prep.textHash)}`, ok: rerenderHash === prep.textHash },
      { id: "V7", title: "Valor e destino", detail: `R$ ${M.formatMoney(q.brl)} ≥ mínimo R$ ${M.formatMoney(onchainMin)} · conta Pix cadastrada`, ok: M.compareMoney(q.brl, onchainMin) >= 0 },
    ];
    op.checks = checks;
    run.phase(3);
    run.say("Antes de qualquer Pix sair, o verificador refaz a frase a partir do que aconteceu na rede e confere sete regras.");
    run.screen(UI.sellProgress(1));
    for (const c of checks) {
      await run.wait(0.1);
      run.log("ver", `${c.id} ${c.ok ? "✓" : "✗"} ${c.title} · ${c.detail}`, c.ok ? "" : "bad");
    }
    op.timings.push({ label: "Rede + verificação", seconds: Math.round((run.t - t0) * 10) / 10 });

    if (checks.some((c) => !c.ok)) {
      run.say("A frase refeita não bate com a que ela leu. A venda é cancelada e nenhum Pix sai.");
      setState("CANCELLED", "bad");
      run.log("ver", "cancel(requestId): o ativo volta para a conta da pessoa · nenhum Pix sai", "bad");
      audit("verifier", "SELL_CANCELLED", op.id, { requestId: op.requestId, regra: checks.filter((c) => !c.ok).map((c) => c.id) });
      run.screen(UI.fail("bad", "Venda cancelada por segurança", "A operação enviada não bate com a frase que você leu. Nada foi vendido e nenhum Pix saiu."));
      return finish(op, run, "bad", "O servidor trocou o mínimo da venda. O verificador re-renderizou a frase, o hash não bateu (V6) e a venda foi cancelada.");
    }

    t0 = run.t;
    state.requests.push(op.requestId);
    run.phase(4);
    run.say("Tudo confere. O Pix é enviado uma única vez para a conta cadastrada dela.");
    run.log("ver", `ordem de pagamento idempotente · chave ${CFG.rede.chainId}:${short(op.txHash, 8, 4)}:0`);
    await run.wait(rnd(0.4, 0.8));
    op.brl = q.brl;
    addHolding(assetId, -M.parseUnits(amount, asset.decimals));
    setState("PIX_SENT", "ok");
    run.log("pix", `Pix de saída ${fmtBrl(q.brl)} → conta cadastrada (DEMO)`, "ok");
    audit("verifier", "PAYOUT_SENT", op.id, { requestId: op.requestId, valor: q.brl, minimo: q.minBrl, textHash: prep.textHash });
    op.timings.push({ label: "Pix", seconds: Math.round((run.t - t0) * 10) / 10 });
    run.screen(UI.sellDone(op));
    return finish(op, run, "ok", "Frase lida, Face ID, venda na rede, sete regras conferidas e Pix de volta.", true);
  }

  async function finish(op, run, outcome, message, success) {
    run.endPhases(outcome);
    await run.idle();
    op.outcome = outcome;
    op.message = message;
    op.success = !!success;
    op.totalSeconds = op.totalSeconds || run.t;
    op.events = run.events;
    state.ops.push(op);
    await auditQueue;
    save();
    return op;
  }

  // =========================================================
  // Dados de exemplo (primeira visita)
  // =========================================================
  async function seed() {
    if (state.seeded) return;
    const runs = [
      { kind: "buy", args: { assetId: "cota-fundo-global", brl: "510.00", scenario: "normal" }, ago: 2 * 86400e3 },
      { kind: "buy", args: { assetId: "bitcoin", brl: "510.00", scenario: "repetido" }, ago: 86400e3 },
      { kind: "buy", args: { assetId: "dolar-digital", brl: "150.00", scenario: "divergente" }, ago: 3 * 3600e3 },
    ];
    for (const r of runs) {
      const op = await runBuy(r.args, new Run(false));
      op.exemplo = true;
      op.createdAt = new Date(Date.now() - r.ago).toISOString();
    }
    state.seeded = true;
    save();
  }

  // =========================================================
  // Interface do simulador
  // =========================================================
  let buyAsset = "cota-fundo-global";
  let sellAsset = null;
  let running = false;
  let currentRun = null;

  function assetButton(a, selected, extra, disabled) {
    return `<button type="button" class="asset" role="radio" aria-checked="${selected}" data-asset="${a.id}" ${disabled ? "disabled" : ""}>
      <span class="asset__ic" style="background:${a.color}">${a.symbol.slice(0, 3)}</span>
      <span class="asset__name">${esc(a.name)}${a.kind === "fund" ? '<span class="badge">destaque</span>' : ""}<small>${esc(a.description)}</small></span>
      <span class="asset__price">${extra}</span></button>`;
  }

  function renderBuyPicker() {
    $("#assetPicker").innerHTML = M.ASSETS.map((a) => {
      const p = M.buyQuote(a, "1000.00").priceBrl;
      return assetButton(a, a.id === buyAsset, `${fmtBrl(p)}<br>por ${a.kind === "fund" ? "cota" : a.symbol}`);
    }).join("");
  }

  function readBuyAmount() {
    const input = $("#buyAmount");
    const v = M.normalizeBrlInput(input.value);
    let err = "";
    if (!v) err = "Digite um valor em reais, com até 2 casas decimais.";
    else if (M.compareMoney(v, M.MIN_BRL) < 0) err = "O valor mínimo é R$ 10,00.";
    else if (M.compareMoney(v, M.MAX_BRL) > 0) err = "O simulador aceita até R$ 50.000,00.";
    input.closest(".amount").classList.toggle("is-invalid", !!err);
    input.setAttribute("aria-invalid", err ? "true" : "false");
    const hint = $("#buyHint");
    hint.textContent = err || "Mínimo R$ 10,00 · até 2 casas decimais.";
    hint.classList.toggle("hint--err", !!err);
    return err ? null : v;
  }

  function renderBuyQuote() {
    const v = readBuyAmount();
    const box = $("#buyQuote");
    if (!v) { box.innerHTML = ""; return; }
    const a = M.getAsset(buyAsset);
    const q = M.buyQuote(a, v);
    box.innerHTML = `
      <div class="quote__row"><span>Você paga</span><b>${fmtBrl(v)}</b></div>
      <div class="quote__row"><span>Você recebe (estimado)</span><b>${esc(M.formatHolding(a, q.amountOut))}</b></div>
      <div class="quote__row"><span>Mínimo garantido (−1%)</span><b>${esc(M.formatHolding(a, q.minOut))}</b></div>
      <div class="quote__row"><span>Rota</span><b>${a.route.join(" → ")}</b></div>
      <div class="quote__row"><span>Câmbio de referência</span><b>R$ 5,10 por US$ 1</b></div>`;
  }

  function renderScenarioSelect() {
    const sel = $("#scenario");
    sel.innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("");
    const upd = () => {
      const s = scenarioOf(sel.value);
      $("#scenarioHint").innerHTML = `${esc(s.hint)}<br><b>Esperado:</b> ${esc(s.expected)}`;
    };
    sel.addEventListener("change", upd);
    upd();
  }

  function renderSellPicker() {
    const owned = M.ASSETS.filter((a) => holding(a.id) > 0n);
    if (!sellAsset || holding(sellAsset) <= 0n) sellAsset = owned.length ? owned[0].id : null;
    $("#sellPicker").innerHTML = M.ASSETS.map((a) => {
      const h = holding(a.id);
      const label = h > 0n ? esc(M.formatHolding(a, M.formatUnits(h, a.decimals))) : "sem saldo";
      return assetButton(a, a.id === sellAsset, label, h <= 0n);
    }).join("");
    const unit = $("#sellUnit");
    const info = $("#sellHolding");
    const btn = $("#runSell");
    if (!sellAsset) {
      info.textContent = "Você ainda não tem ativos. Faça uma compra na aba \"Comprar com Pix\".";
      unit.textContent = "";
      $("#sellAmount").value = "";
      btn.disabled = true;
      renderSellIntent();
      return;
    }
    const a = M.getAsset(sellAsset);
    unit.textContent = a.kind === "fund" ? "cotas" : a.symbol;
    info.textContent = "Você tem " + M.formatHolding(a, M.formatUnits(holding(sellAsset), a.decimals)) + ".";
    setSellFraction(50);
  }

  function setSellFraction(pct) {
    if (!sellAsset) return;
    const a = M.getAsset(sellAsset);
    const units = (holding(sellAsset) * BigInt(pct)) / 100n;
    $("#sellAmount").value = M.formatUnits(units, a.decimals).replace(".", ",");
    renderSellIntent();
  }

  function readSellAmount() {
    if (!sellAsset) return { err: "Sem saldo para vender." };
    const a = M.getAsset(sellAsset);
    let raw = $("#sellAmount").value.trim().replace(/\s/g, "");
    if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(raw)) return { err: "Digite uma quantidade válida." };
    const frac = (raw.split(".")[1] || "");
    if (frac.length > a.decimals) return { err: `${a.name} aceita até ${a.decimals} casas decimais.` };
    const units = M.parseUnits(raw, a.decimals);
    if (units <= 0n) return { err: "A quantidade precisa ser maior que zero." };
    if (units > holding(sellAsset)) return { err: "Você não tem essa quantidade." };
    const amount = M.formatUnits(units, a.decimals);
    const q = M.sellQuote(a, amount);
    if (M.compareMoney(q.minBrl, "1.00") < 0) return { err: "Valor muito pequeno: o mínimo da venda é R$ 1,00." };
    return { amount };
  }

  function renderSellIntent() {
    const box = $("#sellQuoteBox");
    const btn = $("#runSell");
    const r = readSellAmount();
    $("#sellAmount").closest(".amount").classList.toggle("is-invalid", !!r.err && !!sellAsset);
    if (r.err) {
      box.innerHTML = sellAsset ? `<span class="hint--err">${esc(r.err)}</span>` : "";
      $("#intentText").textContent = "—";
      $("#intentHash").textContent = "";
      btn.disabled = true;
      return;
    }
    const prep = prepareSell(sellAsset, r.amount);
    box.innerHTML = `
      <div class="quote__row"><span>Você recebe (estimado)</span><b>${fmtBrl(prep.q.brl)}</b></div>
      <div class="quote__row"><span>Mínimo autorizado (−1%)</span><b>${fmtBrl(prep.q.minBrl)}</b></div>`;
    $("#intentText").textContent = prep.text;
    $("#intentHash").textContent = "textHash = keccak256(frase) = " + prep.textHash;
    btn.disabled = running;
  }

  function updateSellMode() {
    const attack = $("#tamper").checked;
    const btn = $("#runSell");
    btn.classList.toggle("is-attack", attack);
    btn.textContent = attack ? "Confirmar com Face ID (com ataque)" : "Confirmar com Face ID";
  }

  function lockForms(lock) {
    running = lock;
    $$("#buyForm button, #buyForm input, #buyForm select, #sellForm button, #sellForm input").forEach((el) => {
      if (lock) { el.dataset.wasDisabled = el.disabled ? "1" : ""; el.disabled = true; }
      else el.disabled = el.dataset.wasDisabled === "1";
    });
    if (!lock) { $("#log").classList.add("is-done"); const c = $("#log .is-current"); if (c) c.classList.remove("is-current"); }
    updatePace();
  }

  // ---------- controles de ritmo ----------
  function updatePace() {
    const pause = $("#pausePlay");
    pause.disabled = !running;
    pause.innerHTML = pace.paused ? "▶ Continuar" : "❚❚ Pausar";
    pause.setAttribute("aria-pressed", String(pace.paused));
    $("#skipEnd").disabled = !running;
    $(".sim__run").classList.toggle("is-paused", running && pace.paused);
  }

  function bindPace() {
    $("#pausePlay").addEventListener("click", () => setPaused(!pace.paused));
    $("#skipEnd").addEventListener("click", () => {
      pace.skip = true;
      pace.paused = false;
      releaseWaiters();
      updatePace();
    });
    document.addEventListener("keydown", (e) => {
      if (!running || e.target.closest("input, select, textarea")) return;
      if (e.key === " ") { e.preventDefault(); setPaused(!pace.paused); }
    });
    updatePace();
  }

  function resetRunView() {
    pace.skip = false;
    pace.paused = false;
    pace.resumeWaiters = [];
    pace.stepWaiter = null;
    // Em telas estreitas o painel de execução fica abaixo do formulário.
    if (window.innerWidth < 1100) $(".sim__run").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    $("#log").classList.remove("is-done");
    resetActors();
    renderPhases($("#sellForm").hidden ? BUY_PHASES : SELL_PHASES);
    $("#log").innerHTML = "";
    $("#clock").textContent = "0,0 s";
    $("#result").hidden = true;
    $("#result").innerHTML = "";
  }

  async function startBuy(e) {
    e.preventDefault();
    if (running) return;
    const brl = readBuyAmount();
    if (!brl) { $("#buyAmount").focus(); return; }
    lockForms(true);
    resetRunView();
    currentRun = (async () => { try {
      const op = await runBuy({ assetId: buyAsset, brl, scenario: $("#scenario").value }, new Run(true));
      showResult(op);
    } finally {
      lockForms(false);
      renderAll();
    } })();
    await currentRun;
  }

  async function startSell(e) {
    e.preventDefault();
    if (running) return;
    const r = readSellAmount();
    if (r.err) return;
    lockForms(true);
    resetRunView();
    currentRun = (async () => { try {
      const op = await runSell({ assetId: sellAsset, amount: r.amount, tamper: $("#tamper").checked }, new Run(true));
      showResult(op);
    } finally {
      // O ataque é para uma demonstração de cada vez: a próxima venda volta a ser normal.
      $("#sellNormal").checked = true;
      updateSellMode();
      lockForms(false);
      renderAll();
    } })();
    await currentRun;
  }

  // ---------- resultado detalhado ----------
  function calcMemo(op) {
    const a = M.getAsset(op.assetId);
    const usdGross = M.formatUnits((M.parseUnits(op.brl, 6) * 10n ** 6n) / M.parseUnits("5.10", 6), 6);
    const two = (v) => M.formatMoney(M.formatUnits(M.parseUnits(v, 2), 2));
    const lines = [
      `${fmtBrl(op.brl)} ÷ R$ 5,10 = US$ ${two(usdGross)}`,
      `− 0,3% de taxa da troca BRLx → USDx = US$ ${two(op.quote.usd)}`,
    ];
    const out = op.quote.amountOut || op.amountOut || "0";
    if (a.kind === "fund") lines.push(`÷ US$ 10,20 (valor da cota do dia) = ${M.formatShares(out)} (arredonda para baixo, 6 casas)`);
    else if (a.token !== "usd") lines.push(`− 0,3% da troca USDx → ${a.symbol} ÷ US$ ${M.formatAssetAmount(a.referenceUsd)} = ${M.formatAssetAmount(out)} ${a.symbol}`);
    lines.push(`Mínimo aceito na rede (−1%): ${M.formatHolding(a, op.quote.minOut)}`);
    if (!op.success) lines.push("Esta era a cotação. Como o pedido não foi concluído, nada foi entregue.");
    return lines;
  }

  function idRows(op) {
    const rows = [];
    if (op.type === "compra") {
      rows.push(["txid (cobrança)", op.txid], ["endToEndId (Pix)", op.e2e || "—"], ["issuanceId", op.issuanceId], ["Assinatura do webhook", op.signature || "—"]);
    } else {
      rows.push(["textHash", op.textHash], ["requestId", op.requestId || "—"]);
    }
    rows.push(["Transação (simulada)", op.txHash && op.block ? op.txHash : "nenhuma"], ["Bloco (simulado)", op.block || "—"], ["Conta (smart account)", op.account]);
    return rows;
  }

  function resultHtml(op) {
    const a = M.getAsset(op.assetId);
    const icon = op.outcome === "ok" ? "✓" : op.outcome === "warn" ? "!" : "✗";
    const tag = op.outcome === "ok" ? "tag--ok" : op.outcome === "warn" ? "tag--warn" : "tag--bad";
    let summary = "";
    if (op.type === "compra") {
      const s = scenarioOf(op.scenario);
      summary = `
        <table>
          <tr><td>Você pagou</td><td>${fmtBrl(op.paidBrl || op.brl)}</td></tr>
          <tr><td>Você recebeu</td><td>${op.success ? esc(M.formatHolding(a, op.amountOut)) : "nada (nenhuma cota criada)"}</td></tr>
          <tr><td>Preço</td><td>${fmtBrl(op.quote.priceBrl)} por ${a.kind === "fund" ? "cota" : "1 " + a.symbol}</td></tr>
          <tr><td>Câmbio usado</td><td>R$ 5,10 por US$ 1</td></tr>
          <tr><td>Comprovante</td><td>${op.id}</td></tr>
          <tr><td>Rede</td><td>Base Sepolia (rede de teste)</td></tr>
          <tr><td>Estado final</td><td>${op.state}</td></tr>
        </table>
        <h4 style="margin-top:16px">Esperado × obtido</h4>
        <table>
          <tr><td>Cenário</td><td>${esc(s.label)}</td></tr>
          <tr><td>Esperado</td><td>${esc(s.expected)}</td></tr>
          <tr><td>Obtido</td><td>${op.state} · ${op.emissions} emissão(ões) · ${op.deliveries} entrega(s) do webhook, ${op.deduped} duplicada(s) ignorada(s)</td></tr>
        </table>`;
    } else {
      summary = `
        <table>
          <tr><td>Você vendeu</td><td>${esc(M.formatHolding(a, op.amount))}</td></tr>
          <tr><td>Pix recebido</td><td>${op.success ? fmtBrl(op.brl) : "nenhum"}</td></tr>
          <tr><td>Mínimo autorizado</td><td>${fmtBrl(op.minBrl)}</td></tr>
          <tr><td>Comprovante</td><td>${op.id}</td></tr>
          <tr><td>Estado final</td><td>${op.state}</td></tr>
        </table>
        <h4 style="margin-top:16px">Frase autorizada</h4>
        <p style="font-size:.9rem;margin:0">“${esc(op.text)}”</p>`;
    }
    const right = op.type === "compra"
      ? `<h4>Memória de cálculo</h4><ul class="checks">${calcMemo(op).map((l) => `<li><span class="ok">=</span><span>${esc(l)}</span></li>`).join("")}</ul>`
      : `<h4>Regras do verificador</h4><ul class="checks">${op.checks.map((c) => `<li><span class="${c.ok ? "ok" : "no"}">${c.ok ? "✓" : "✗"}</span><span><b>${c.id}</b> ${esc(c.title)}<small class="mono">${esc(c.detail)}</small></span></li>`).join("")}</ul>`;
    return `
      <h3><span class="tag ${tag}">${icon} ${op.state}</span> ${esc(op.message)}</h3>
      <p class="muted" style="font-size:.9rem">Tempo total: <b>${fmtSec(op.totalSeconds)}</b> · ${op.timings.map((t) => `${t.label} ${fmtSec(t.seconds)}`).join(" · ")}</p>
      <div class="result__grid">
        <div>${summary}</div>
        <div>${right}
          <h4 style="margin-top:16px">Identificadores</h4>
          <table>${idRows(op).map(([k, v]) => `<tr><td>${k}</td><td class="mono">${esc(v)}</td></tr>`).join("")}</table>
        </div>
      </div>`;
  }

  function showResult(op) {
    const box = $("#result");
    box.innerHTML = resultHtml(op) + `<p style="margin:16px 0 0"><a href="#dashboard">Ver no dashboard →</a> · <a href="#transparencia">Ver na trilha de auditoria →</a></p>`;
    box.hidden = false;
    box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
  }

  // =========================================================
  // Dashboard
  // =========================================================
  function sumMoney(list) {
    return M.formatUnits(list.reduce((s, v) => s + M.parseUnits(v, 2), 0n), 2);
  }

  function portfolio() {
    return M.ASSETS.map((a) => {
      const h = holding(a.id);
      if (h <= 0n) return null;
      const amount = M.formatUnits(h, a.decimals);
      return { a, amount, brl: M.sellQuote(a, amount).brl };
    }).filter(Boolean);
  }

  function renderKpis() {
    const buys = state.ops.filter((o) => o.type === "compra");
    const okBuys = buys.filter((o) => o.success);
    const sells = state.ops.filter((o) => o.type === "venda" && o.success);
    const port = portfolio();
    const total = state.ops.length;
    const okCount = state.ops.filter((o) => o.success).length;
    const avg = okBuys.length ? okBuys.reduce((s, o) => s + o.totalSeconds, 0) / okBuys.length : 0;
    const deduped = state.ops.reduce((s, o) => s + (o.deduped || 0), 0);
    const dupEmissions = state.ops.filter((o) => (o.emissions || 0) > 1).length;
    const fund = holding("cota-fundo-global");
    const k = [
      { l: "Total investido", v: fmtBrl(sumMoney(okBuys.map((o) => o.brl))), s: `${okBuys.length} compra(s) concluída(s)` },
      { l: "Valor atual estimado", v: fmtBrl(sumMoney(port.map((p) => p.brl))), s: "se vendesse tudo agora" },
      { l: "Cotas do fundo", v: fund > 0n ? M.formatShares(M.formatUnits(fund, 6)) : "0 cota", s: "Cota Fundo Global" },
      { l: "Recebido em vendas", v: fmtBrl(sumMoney(sells.map((o) => o.brl))), s: `${sells.length} venda(s) com Pix` },
      { l: "Tempo médio da compra", v: okBuys.length ? fmtSec(avg) : "—", s: "meta: menos de 60 s", cls: avg && avg < 60 ? "kpi--ok" : "" },
      { l: "Operações", v: String(total), s: total ? `${Math.round((okCount / total) * 100)}% concluídas, o resto falhou sem sucesso silencioso` : "nenhuma ainda" },
      { l: "Avisos duplicados ignorados", v: String(deduped), s: "webhooks repetidos que não compraram de novo" },
      { l: "Emissões duplicadas", v: String(dupEmissions), s: "um Pix nunca compra duas vezes", cls: "kpi--dark" },
    ];
    $("#kpis").innerHTML = k.map((x) => `<div class="kpi ${x.cls || ""}"><span>${x.l}</span><b>${esc(x.v)}</b><small>${esc(x.s)}</small></div>`).join("");
  }

  function renderDonut() {
    const port = portfolio();
    const total = port.reduce((s, p) => s + Number(p.brl), 0);
    const r = 70, cx = 95, cy = 95, circ = 2 * Math.PI * r;
    let off = 0;
    const arcs = port.map((p) => {
      const frac = total ? Number(p.brl) / total : 0;
      const len = frac * circ;
      const el = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.a.color}" stroke-width="26" stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-off}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(p.a.name)}: ${fmtBrl(p.brl)}</title></circle>`;
      off += len;
      return el;
    }).join("");
    $("#donut").innerHTML = `<svg viewBox="0 0 190 190" role="img" aria-label="Distribuição da carteira">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eee8e0" stroke-width="26"/>${arcs}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" style="font:800 17px Inter;fill:#1c1b19">${total ? fmtBrl(total.toFixed(2)) : "R$ 0,00"}</text>
      <text x="${cx}" y="${cy + 16}" text-anchor="middle" style="font:500 11px Inter;fill:#5c554d">valor estimado</text></svg>`;
    $("#donutLegend").innerHTML = port.length
      ? port.map((p) => `<li><i style="background:${p.a.color}"></i><span>${esc(p.a.name)}<small>${esc(M.formatHolding(p.a, p.amount))}</small></span><b>${total ? Math.round((Number(p.brl) / total) * 100) : 0}%</b></li>`).join("")
      : `<li class="muted">Sem ativos no momento.</li>`;
  }

  function renderBars() {
    const ops = state.ops.slice(-12);
    const W = 520, H = 220, pad = { l: 34, r: 10, t: 14, b: 30 };
    const max = 60;
    const bw = ops.length ? (W - pad.l - pad.r) / ops.length : 0;
    const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - Math.min(v, max) / max);
    const colors = { ok: "#2f6b45", bad: "#a33a2b", warn: "#b88a2a" };
    const grid = [0, 15, 30, 45, 60].map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 60 ? "#a33a2b" : "#ece5dc"}" stroke-dasharray="${v === 60 ? "5 4" : ""}"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}s</text>`).join("");
    const bars = ops.map((o, i) => {
      const x = pad.l + i * bw + bw * 0.18;
      const w = bw * 0.64;
      const top = y(o.totalSeconds);
      const a = M.getAsset(o.assetId);
      return `<g><rect x="${x}" y="${top}" width="${w}" height="${H - pad.b - top}" rx="5" fill="${colors[o.outcome] || "#8c5a3c"}" opacity="${o.type === "venda" ? 0.7 : 1}"><title>${o.id} · ${o.type} ${esc(a.name)} · ${fmtSec(o.totalSeconds)} · ${o.state}</title></rect>
        <text x="${x + w / 2}" y="${top - 4}" text-anchor="middle" style="font-weight:600;fill:#1c1b19">${Math.round(o.totalSeconds)}</text>
        <text x="${x + w / 2}" y="${H - pad.b + 14}" text-anchor="middle">${o.type === "venda" ? "V" : "C"}${a.symbol.slice(0, 3)}</text></g>`;
    }).join("");
    $("#barChart").className = "chart";
    $("#barChart").innerHTML = ops.length
      ? `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tempo de cada jornada em segundos">${grid}${bars}<text x="${W - pad.r}" y="${y(60) - 5}" text-anchor="end" style="fill:#a33a2b;font-weight:600">limite 60 s</text></svg>
         <p class="muted" style="font-size:.8rem;margin:6px 0 0">C = compra, V = venda · verde concluída, vermelho falhou, amarelo em revisão.</p>`
      : `<p class="muted">Nenhuma operação ainda.</p>`;
  }

  function renderStack() {
    const okBuys = state.ops.filter((o) => o.type === "compra" && o.success);
    const labels = ["Entrar", "Escolher", "Valor", "Pagar", "Confirmação"];
    const colors = ["#8c5a3c", "#a66d4b", "#c9967a", "#d9b9a3", "#2f6b45"];
    if (!okBuys.length) { $("#stackChart").innerHTML = `<p class="muted">Nenhuma compra concluída ainda.</p>`; return; }
    const avgs = labels.map((l) => okBuys.reduce((s, o) => s + ((o.timings.find((t) => t.label === l) || {}).seconds || 0), 0) / okBuys.length);
    const total = avgs.reduce((a, b) => a + b, 0);
    const W = 520, barH = 40;
    let x = 0;
    const segs = avgs.map((v, i) => {
      const w = (v / 60) * W;
      const g = `<rect x="${x}" y="0" width="${w}" height="${barH}" fill="${colors[i]}"><title>${labels[i]}: ${fmtSec(v)}</title></rect>`;
      x += w;
      return g;
    }).join("");
    const sells = state.ops.filter((o) => o.type === "venda" && o.success);
    const pixAvg = sells.length ? sells.reduce((s, o) => s + o.timings.filter((t) => t.label !== "Confirmar").reduce((a, t) => a + t.seconds, 0), 0) / sells.length : null;
    $("#stackChart").className = "chart";
    $("#stackChart").innerHTML = `
      <svg viewBox="0 0 ${W} ${barH + 26}" role="img" aria-label="Tempo médio por etapa">
        <rect x="0" y="0" width="${W}" height="${barH}" rx="10" fill="#eee8e0"/>
        <clipPath id="clipStack"><rect x="0" y="0" width="${W}" height="${barH}" rx="10"/></clipPath>
        <g clip-path="url(#clipStack)">${segs}</g>
        <line x1="${(total / 60) * W}" x2="${(total / 60) * W}" y1="0" y2="${barH + 6}" stroke="#1c1b19"/>
        <text x="${Math.min((total / 60) * W, W - 40)}" y="${barH + 20}" text-anchor="middle" style="font-weight:700;fill:#1c1b19">${fmtSec(total)}</text>
        <text x="${W}" y="${barH + 20}" text-anchor="end">60 s</text>
      </svg>
      <ul class="legend" style="margin-top:12px">${labels.map((l, i) => `<li><i style="background:${colors[i]}"></i><span>${l}</span><b>${fmtSec(avgs[i])}</b></li>`).join("")}</ul>
      <p class="muted" style="font-size:.85rem;margin:12px 0 0">A maior parte do tempo é da pessoa (entrar, escolher, digitar, pagar). A confirmação, do webhook ao recibo, leva ${fmtSec(avgs[4])} em média.${pixAvg !== null ? ` Nas vendas, da confirmação ao Pix: ${fmtSec(pixAvg)}.` : ""}</p>`;
  }

  const BUY_PATH = ["CREATED", "PAID", "ISSUING", "ISSUED", "RECEIPT_READY"];
  const SELL_PATH = ["REQUESTED", "PIX_SENT"];

  function stateTag(op) {
    const cls = op.outcome === "ok" ? "tag--ok" : op.outcome === "warn" ? "tag--warn" : "tag--bad";
    return `<span class="tag ${cls}">${op.state}</span>`;
  }

  function renderStatus() {
    const op = state.ops[state.ops.length - 1];
    let last = `<p class="muted">Nenhuma operação ainda.</p>`;
    if (op) {
      const a = M.getAsset(op.assetId);
      const path = op.type === "compra" ? BUY_PATH : SELL_PATH;
      const extra = op.success ? [] : [op.state];
      const mini = [...path.filter((s) => op.success || op.states.includes(s)), ...extra.filter((s) => !path.includes(s))]
        .map((s) => `<span class="${op.states.includes(s) ? (s === op.state && !op.success ? (op.outcome === "warn" ? "is-warn" : "is-bad") : "is-on") : ""}">${s}</span>`).join("");
      last = `<div class="last-op">
        <div class="last-op__top"><b>${op.type === "compra" ? "Compra" : "Venda"} · ${esc(a.name)}</b>${stateTag(op)}</div>
        <p style="margin:0 0 10px;font-size:.9rem" class="muted">${esc(op.message)}</p>
        <div class="mini-states">${mini}</div>
        <p class="muted" style="font-size:.8rem;margin:10px 0 0">${op.id} · ${fmtDate(op.createdAt)} · ${fmtSec(op.totalSeconds)}</p>
      </div>`;
    }
    const services = [
      ["App (web, mobile-first)", "pronto"], ["PSP Pix simulado + banco DEMO", "simulado"], ["API · webhook · outbox", "simulado"],
      ["Worker de emissão", "simulado"], ["Verificador V1–V7", "simulado"], [`${CFG.rede.nome} (chainId ${CFG.rede.chainId})`, "contratos implantados"],
    ];
    $("#status").innerHTML = `${last}<ul class="status-list">${services.map(([n, s]) => `<li><span class="led"></span>${esc(n)}<b>${s}</b></li>`).join("")}</ul>`;
  }

  // =========================================================
  // Histórico
  // =========================================================
  let filter = "todas";
  function renderHistory() {
    const ops = state.ops.slice().reverse().filter((o) =>
      filter === "todas" ? true : filter === "falha" ? !o.success : o.type === filter);
    $("#historyTable tbody").innerHTML = ops.map((o) => {
      const a = M.getAsset(o.assetId);
      const qty = o.type === "compra" ? (o.success ? M.formatHolding(a, o.amountOut) : "—") : M.formatHolding(a, o.amount);
      const val = o.type === "compra" ? fmtBrl(o.brl) : o.success ? fmtBrl(o.brl) : "—";
      return `<tr>
        <td>${fmtDate(o.createdAt)}</td>
        <td><b>${o.id}</b>${o.exemplo ? ' <span class="tag">exemplo</span>' : ""}${o.scenario === "frase-adulterada" ? ' <span class="tag tag--bad">ataque simulado</span>' : o.type === "compra" && o.scenario && o.scenario !== "normal" ? ` <span class="tag">${esc(scenarioOf(o.scenario).label)}</span>` : ""}</td>
        <td>${o.type === "compra" ? "Compra" : "Venda"}</td>
        <td>${esc(a.name)}</td>
        <td class="num">${val}</td>
        <td class="num">${esc(qty)}</td>
        <td>${stateTag(o)}</td>
        <td class="num">${fmtSec(o.totalSeconds)}</td>
        <td><button class="link-btn" data-op="${o.id}">Detalhes</button></td></tr>`;
    }).join("");
    $("#historyEmpty").hidden = ops.length > 0;
  }

  function openOp(id) {
    const op = state.ops.find((o) => o.id === id);
    if (!op) return;
    const a = M.getAsset(op.assetId);
    $("#opModalBody").innerHTML = `
      <p class="eyebrow">${op.type === "compra" ? "Compra" : "Venda"} · ${esc(a.name)} · ${fmtDate(op.createdAt)}</p>
      <div class="result" style="margin:0;padding:0;background:none">${resultHtml(op)}</div>
      <h4 style="margin-top:20px;font-size:.8rem;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)">Linha do tempo por trás da tela</h4>
      <ol class="timeline">${(op.events || []).map((e) => `<li><span style="color:#6f675e">${fmtSec(e.t)}</span> <span class="who who--${e.who}">${WHO[e.who]}</span> ${e.msg}</li>`).join("")}</ol>`;
    const dlg = $("#opModal");
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
  }

  // =========================================================
  // Transparência
  // =========================================================
  function renderContracts() {
    $("#contracts").innerHTML = CFG.contratos.map((c) => `
      <a class="contract" href="${EXPLORER}/address/${c.endereco}" target="_blank" rel="noopener">
        <b>${esc(c.nome)} <span>Basescan ↗</span></b><small>${esc(c.papel)}</small><code>${c.endereco}</code></a>`).join("");
  }

  function renderTx() {
    const ops = state.ops.slice().reverse();
    $("#txTable tbody").innerHTML = ops.map((o) => {
      let event = "—", ident = o.issuanceId || o.requestId || "—", val = "", tx = "—", block = "—";
      if (o.type === "compra") {
        if (o.success) { event = "Bought"; val = `<span class="tag tag--ok">confirmado · ${o.emissions} emissão</span>`; }
        else if (o.revert) { event = `revert ${o.revert}`; val = `<span class="tag tag--bad">revertido · nada emitido</span>`; }
        else { event = "sem transação"; val = `<span class="tag tag--bad">${o.state} · nada emitido</span>`; }
      } else {
        event = "SellRequested";
        val = o.success ? `<span class="tag tag--ok">V1–V7 ✓ · Pix enviado</span>` : `<span class="tag tag--bad">${o.checks.filter((c) => !c.ok).map((c) => c.id).join(", ")} ✗ · cancelado</span>`;
      }
      if (o.block) { tx = `<span title="${o.txHash}">${short(o.txHash)}</span> <span class="tag tag--sim">simulada</span>`; block = o.block; }
      if (o.revert === "NotEligible" || o.revert) { tx = `<span class="tag tag--sim">simulada · revertida</span>`; }
      return `<tr><td>${o.id}</td><td>${esc(event)}</td><td title="${esc(ident)}">${esc(short(ident, 12, 8))}</td><td>${tx}</td><td>${block}</td><td>${val}</td></tr>`;
    }).join("") || `<tr><td colspan="6" class="empty">Nenhuma operação ainda.</td></tr>`;
  }

  let tamperBackup = null;
  function renderChain(marks) {
    const list = state.audit.slice().reverse();
    $("#chain").innerHTML = list.map((e) => {
      const m = marks ? marks[e.seq] : "";
      return `<li class="${m === "bad" ? "is-broken" : m === "ok" ? "is-verified" : ""}">
        <span class="seq">#${e.seq}</span>
        <span class="act"><b>${esc(e.action)}</b><small>${esc(e.actor)} · ${esc(e.ref)}</small></span>
        <span class="h"><small>payloadHash</small>${short(e.payloadHash, 14, 6)}</span>
        <span class="h"><small>hash ← prevHash ${short(e.prevHash, 6, 4)}</small>${short(e.hash, 20, 8)}</span></li>`;
    }).join("") || `<li>Nenhum registro ainda.</li>`;
  }

  async function verifyChain() {
    const marks = {};
    let broken = null;
    let prev = "0".repeat(64);
    for (const e of state.audit) {
      const ph = await C.sha256(JSON.stringify(e.payload));
      const h = await C.sha256(prev + ph + e.seq);
      const ok = broken === null && ph === e.payloadHash && e.prevHash === prev && h === e.hash;
      if (!ok && broken === null) broken = e.seq;
      marks[e.seq] = broken === null ? "ok" : "bad";
      prev = e.hash;
    }
    renderChain(marks);
    const box = $("#chainResult");
    if (broken === null) {
      box.className = "audit__result is-ok";
      box.textContent = `✓ Cadeia íntegra: ${state.audit.length} registros conferidos, hash por hash.`;
    } else {
      box.className = "audit__result is-bad";
      box.textContent = `✗ Cadeia quebrada no registro #${broken}: o conteúdo não bate com o hash gravado. Todos os registros seguintes perdem a garantia.`;
    }
  }

  function tamperChain() {
    const btn = $("#tamperChain");
    if (tamperBackup) {
      const e = state.audit.find((x) => x.seq === tamperBackup.seq);
      if (e) e.payload = tamperBackup.payload;
      tamperBackup = null;
      btn.textContent = "Simular adulteração";
      save();
      verifyChain();
      return;
    }
    const candidates = state.audit.filter((e) => e.payload && (e.payload.valor || e.payload.quantidade));
    const target = candidates[Math.floor(candidates.length / 2)] || state.audit[0];
    if (!target) return;
    tamperBackup = { seq: target.seq, payload: JSON.parse(JSON.stringify(target.payload)) };
    if (target.payload.valor) target.payload.valor = "99999.00"; else target.payload.quantidade = "1000";
    btn.textContent = "Desfazer adulteração";
    save();
    $("#chainResult").className = "audit__result is-bad";
    $("#chainResult").textContent = `O registro #${target.seq} (${target.action}) foi alterado para mostrar outro valor. Clique em "Verificar integridade".`;
    renderChain();
  }

  // =========================================================
  // Conteúdo estático renderizado por JS
  // =========================================================
  const CONCEPTS = [
    ["🔑", "Passkey", "Uma chave criada pelo celular e liberada com Face ID ou digital.", "Padrão WebAuthn com curva P-256. A parte secreta nunca sai do chip do celular; a API guarda só a chave pública. Para entrar, o celular assina um desafio de uso único e a API confere a assinatura. Não existe senha, frase de recuperação nem chave guardada no servidor."],
    ["👛", "Conta inteligente (carteira invisível)", "A conta na rede que guarda os ativos. A pessoa nunca precisa saber que ela existe.", "É uma Coinbase Smart Wallet v1.1 (ERC-4337) cuja única dona é a passkey. O endereço é calculado antes de a conta existir, então as compras já chegam nele. A conta é implantada na primeira venda."],
    ["⛽", "Gás patrocinado", "A taxa da rede é paga por nós. A pessoa não vê nem paga gás.", "A API faz o papel de bundler e envia EntryPoint.handleOps (v0.6) pagando o gás. Em produção, um bundler + paymaster de terceiros faz isso sem mudar a conta nem os contratos."],
    ["💸", "Pix simulado", "Um provedor de Pix próprio, só para a demonstração.", "O pix-sim imita os nomes da API Pix do Banco Central (cob, txid, endToEndId, webhook). Os QRs têm prefixo DEMO e nenhuma chave real. No Pix real, a autenticação com o provedor é por mTLS; aqui usamos HMAC, documentado no README."],
    ["🔁", "Webhook idempotente", "O mesmo aviso de pagamento nunca compra duas vezes.", "O endToEndId do Pix é chave única. Se o mesmo aviso chega de novo, a API devolve 200 com o estado já registrado. Exemplo do guia: DEMO-PAG-001 confirma R$ 100 e emite 10 cotas; o reenvio não emite mais nada."],
    ["📦", "Outbox e reconciliação", "O pedido é gravado antes de qualquer envio, e nada é reenviado às cegas.", "O webhook só recebe 200 depois do COMMIT que grava o pedido como PAID e cria o job na outbox. Se a rede cai depois do envio, o worker pergunta issued(issuanceId) ao contrato antes de tentar de novo."],
    ["🪙", "Real digital (BRLx)", "O Pix confirmado vira um real digital fictício, lastreado na custódia simulada.", "O OnRampRouter emite BRLx no valor do Pix e troca na rota do ativo: BRLx → USDx → BTC, por exemplo. Para a cota do fundo, troca por USDx e chama FundShares.subscribe ao valor do dia."],
    ["🔄", "Corretora descentralizada (Uniswap V3)", "A troca acontece em contratos públicos, não numa mesa nossa.", "Usamos o SwapRouter02 e o QuoterV2 oficiais da Uniswap V3 na Base Sepolia, com pools próprios. O app fala com um IDexAdapter, então trocar para PancakeSwap V3 em produção não muda telas nem backend."],
    ["🛡️", "Proteção de preço", "Se o preço piorar mais de 1% até o Pix cair, nada é comprado.", "minOut = cotação × (1 − 1%). A compra on-chain exige amountOut ≥ minOut; se não der, a transação inteira reverte, o pedido vai para REJECTED e o Pix é estornado."],
    ["⚛️", "Tudo ou nada", "Emissão do real digital, troca e entrega acontecem juntas, ou nenhuma acontece.", "settleBuy é uma única transação EVM. Pix e blockchain não compartilham uma transação de banco de dados: a perna Pix é eventual e reconciliada por identificadores únicos (issuanceId na compra, requestId na venda)."],
    ["📝", "O que você lê é o que você autoriza", "A frase em português é a mesma que o verificador confere.", "Uma única função (renderSell) gera a frase no app e no verificador. O keccak256 da frase (textHash, normalizada em NFC) vai dentro da operação assinada. Se o backend trocar qualquer parâmetro, o hash não bate e a venda é cancelada."],
    ["✅", "Verificador V1–V7", "Sete regras determinísticas antes de qualquer Pix sair.", "V1 contrato e rede oficiais · V2 cotista certo · V3 elegível · V4 dentro do prazo · V5 ainda não pago · V6 frase confere · V7 valor e destino. Rodar de novo sobre os mesmos eventos dá as mesmas decisões, então qualquer pessoa pode auditar."],
    ["🔍", "Registro público", "Qualquer pessoa confere a compra no explorador da rede.", "As operações ficam na Base Sepolia, com blocos a cada ~2 s. On-chain existe só endereço e elegível sim/não: nenhum dado pessoal."],
    ["🧪", "Rede de teste", "Tudo roda na Base Sepolia, onde nada tem valor real.", "chainId 84532. Os ativos são ERC-20 próprios com nome e preço de referência dos reais. As chaves são só de testnet e nenhuma fica no repositório."],
  ];

  const TECH = [
    ["Front-end", "Next.js + Tailwind v4", "Web App mobile-first, tema exportado do FigCraft"],
    ["Back-end", "Fastify + TypeScript", "API, PSP Pix simulado, worker de emissão e verificador"],
    ["Web3", "viem", "Operações ERC-4337, leitura de eventos e cotações"],
    ["Login", "WebAuthn (passkeys)", "Face ID / digital, P-256, desafio de uso único"],
    ["Conta", "Coinbase Smart Wallet v1.1", "ERC-4337 v0.6, dona única = passkey"],
    ["Contratos", "Solidity + Foundry + OpenZeppelin", "Testes unitários, fuzz, invariantes e fork da Base Sepolia"],
    ["Rede", "Base Sepolia", "Blocos de ~2 s e precompile P-256"],
    ["DEX", "Uniswap V3 oficial", "SwapRouter02 + QuoterV2, adaptador compatível com PancakeSwap V3"],
    ["Monorepo", "pnpm workspaces", "Pacotes compartilhados intent-text, market e shared-types"],
    ["Testes", "Vitest + Foundry", "Idempotência, concorrência e invariantes"],
    ["Design", "FigCraft", "Design system, telas e quadros do vídeo"],
    ["Vídeo", "FilmCraft + edge-tts", "Pitch 16:9 com legendas e narração pt-BR"],
  ];

  const CONCEPT_CATS = ["conta", "conta", "rede", "pix", "pix", "pix", "rede", "rede", "confianca", "rede", "confianca", "confianca", "confianca", "rede"];
  const CAT_LABEL = { conta: "Conta", pix: "Pix", rede: "Rede", confianca: "Confiança" };

  // Comparativo: o nosso jeito × o jeito tradicional.
  const VS = [
    ["Facilidade", "Entra com o rosto. Nenhuma senha, nenhum app extra, nenhuma frase para decorar.", "Cadastro na corretora, depois outro app de carteira, uma senha em cada um e 12 palavras escritas num papel."],
    ["Velocidade", "Do toque ao recibo em 22 s. A compra na rede leva cerca de 1 s.", "Depósito, ordem de compra e saque para a carteira: de minutos a horas, às vezes dias."],
    ["A cota é sua", "A cota chega na conta dela na rede. Só a passkey dela autoriza mover.", "Na corretora ela vê um saldo, mas quem guarda e move é a instituição. Para ser dela, precisa sacar para uma carteira."],
    ["Custo", "O gás é por nossa conta. Antes de pagar, ela vê quanto recebe e o mínimo garantido.", "Taxa de saque, taxa de rede e spread aparecem em telas diferentes, com nomes técnicos."],
    ["Linguagem", "Nenhum termo técnico na jornada, e um teste automático confere isso a cada mudança.", "Seed phrase, gás, endereço 0x…, rede, assinatura: cada palavra é um ponto de abandono."],
    ["Autorização", "Antes de vender, ela lê em português o que autoriza, e o sistema confere que a operação é exatamente essa.", "A carteira pede para “assinar” mensagens técnicas que quase ninguém consegue ler."],
    ["Erro no caminho", "Um Pix repetido nunca compra duas vezes. Se o preço muda mais de 1%, nada é comprado e o dinheiro volta.", "Endereço ou rede errada no saque, e a moeda pode se perder para sempre."],
    ["Golpe e site falso", "A passkey só funciona no endereço verdadeiro do app. Um site falso não consegue usá-la.", "Quem descobre as 12 palavras leva tudo, e sites falsos pedem justamente essas palavras."],
    ["Perder o celular", "Com a sincronização do iCloud ou do Google ligada, a passkey volta no celular novo.", "Sem o papel com as 12 palavras, a carteira some junto com o celular."],
  ];

  function renderVs() {
    $("#vsRows").innerHTML = VS.map(([crit, ours, theirs], i) => `
      <div class="vs__row" style="--d:${Math.min(i, 8) * 0.05}s">
        <span class="vs__crit">${esc(crit)}</span>
        <div class="vs__cell vs__cell--ours"><span class="vs__mark vs__mark--ok" aria-label="Cota no Pix">✓</span><p>${esc(ours)}</p></div>
        <div class="vs__cell vs__cell--theirs"><span class="vs__mark vs__mark--no" aria-label="Tradicional">✗</span><p>${esc(theirs)}</p></div>
      </div>`).join("");
  }

  function bindRace() {
    const races = $$(".race");
    const play = () => races.forEach((r) => { r.classList.remove("is-run"); void r.offsetWidth; r.classList.add("is-run"); });
    new IntersectionObserver((entries, obs) => {
      if (entries[0].isIntersecting) { play(); obs.disconnect(); }
    }, { threshold: 0.4 }).observe($("#vs .vs__row--head"));
  }

  function renderStatic() {
    renderVs();
    $("#concepts").innerHTML = CONCEPTS.map(([ic, t, s, b], i) => {
      const cat = CONCEPT_CATS[i] || "rede";
      return `
      <article class="concept spot reveal${cat === "conta" ? "" : " is-hidden"}" data-cat="${cat}">
        <div class="concept__top"><span class="concept__ic" aria-hidden="true">${ic}</span><span class="concept__cat">${CAT_LABEL[cat]}</span></div>
        <h4>${esc(t)}</h4>
        <p>${esc(s)}</p>
        <div class="concept__more" id="cm${i}"><div><p>${esc(b)}</p></div></div>
        <button type="button" class="concept__btn" aria-expanded="false" aria-controls="cm${i}">Saiba mais</button>
      </article>`;
    }).join("");
    $("#tech").innerHTML = TECH.map(([k, t, s]) => `<div class="tech-item spot reveal"><span>${esc(k)}</span><b>${esc(t)}</b><small>${esc(s)}</small></div>`).join("");
    $("#team").innerHTML = CFG.equipe.map((m) => {
      const initials = m.nome.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
      const tag = m.github ? "a" : "div";
      const href = m.github ? ` href="${esc(m.github)}" target="_blank" rel="noopener"` : "";
      return `<${tag} class="member spot reveal"${href}><span class="member__av">${esc(initials)}</span><span><b>${esc(m.nome)}</b>${m.papel ? `<small>${esc(m.papel)}</small>` : ""}</span></${tag}>`;
    }).join("");

    const L = CFG.links;
    $("#lnkGithub").href = L.github;
    $("#lnkCodigo").href = L.codigo;
    $("#lnkDesafio").href = L.desafio;
    if (L.app) {
      const a = document.createElement("a");
      a.className = "btn btn--ghost-light btn--lg";
      a.href = L.app; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Abrir o app ↗";
      $(".hero__ctas").appendChild(a);
    }

    const vf = $("#videoFrame");
    const url = L.video || "";
    const yt = /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(url);
    if (yt) {
      vf.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0" title="Pitch do Cota no Pix" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>`;
    } else if (/\.(mp4|webm)(\?|$)/i.test(url)) {
      vf.innerHTML = `<video src="${esc(url)}" controls preload="metadata" style="width:100%;height:100%"></video>`;
    } else {
      vf.innerHTML = `<div class="video-placeholder"><div><div class="video-placeholder__play">▶</div><b>Vídeo pitch · 2:55</b><p>Adicione o link do YouTube em js/config.js (links.video).</p></div></div>`;
    }

    // Barra dos 60 segundos
    const budget = [["Entrar", 7, "#e9b896"], ["Escolher", 6, "#d9a382"], ["Valor", 7, "#c9967a"], ["Pagar o Pix", 14, "#b07a5a"], ["Confirmação", 10, "#7fc497"], ["Recibo", 5, "#a8ddb8"]];
    $("#sixtyBar").innerHTML = budget.map(([l, s, c]) => `<div class="seg" data-w="${(s / 60) * 100}" style="background:${c}">${l} · ${s}s</div>`).join("");
    $("#sixtyLegend").innerHTML = budget.map(([l, s, c]) => `<span><i style="background:${c}"></i>${l} ${s} s</span>`).join("");
  }

  function renderAll() {
    renderKpis();
    renderDonut();
    renderBars();
    renderStack();
    renderStatus();
    renderHistory();
    renderTx();
    renderChain();
    renderSellPicker();
  }

  // =========================================================
  // Interações da página
  // =========================================================
  // Troca de conteúdo com View Transitions quando o navegador suporta.
  const transition = (fn) => {
    if (document.startViewTransition && !reduceMotion) document.startViewTransition(fn);
    else fn();
  };

  // Números que contam ao entrar na tela (data-count, data-decimals).
  function countUp(el) {
    const to = Number(el.dataset.count);
    const dec = Number(el.dataset.decimals || 0);
    const fmt = (v) => v.toFixed(dec).replace(".", ",");
    if (reduceMotion) { el.textContent = fmt(to); return; }
    const start = performance.now();
    const dur = 1400;
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      el.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Jornada: celular fixo que acompanha a etapa ativa.
  function bindJourney() {
    const steps = $$("#journeySteps .jstep");
    const imgs = $$("#journeyScreens img");
    const list = $("#journeySteps");
    const clock = $("#journeyClock");
    let current = -1;
    const activate = (i) => {
      if (i === current) return;
      current = i;
      steps.forEach((s, k) => {
        s.classList.toggle("is-active", k === i);
        s.classList.toggle("is-past", k < i);
      });
      imgs.forEach((img, k) => img.classList.toggle("is-active", k === i));
      clock.textContent = steps[i].dataset.acc + " s";
      list.style.setProperty("--jp", steps.length > 1 ? (i / (steps.length - 1)) * 100 + "%" : "0%");
    };
    steps.forEach((s, i) => $("button", s).addEventListener("click", () => activate(i)));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) activate(Number(en.target.dataset.i)); });
    }, { rootMargin: "-45% 0px -45% 0px" });
    steps.forEach((s) => io.observe(s));
    activate(0);
  }

  // Conceitos: filtro por tema e "saiba mais".
  function bindConcepts() {
    $("#conceptFilter").addEventListener("click", (e) => {
      const b = e.target.closest(".cfilter");
      if (!b) return;
      transition(() => {
        $$(".cfilter").forEach((x) => x.classList.toggle("is-active", x === b));
        $$("#concepts .concept").forEach((c) => {
          const show = c.dataset.cat === b.dataset.cat;
          c.classList.toggle("is-hidden", !show);
          if (show) c.classList.add("is-in");
        });
      });
    });
    $("#concepts").addEventListener("click", (e) => {
      const b = e.target.closest(".concept__btn");
      if (!b) return;
      const card = b.closest(".concept");
      const open = !card.classList.contains("is-open");
      card.classList.toggle("is-open", open);
      b.setAttribute("aria-expanded", String(open));
      b.textContent = open ? "Menos" : "Saiba mais";
    });
  }

  function bindPage() {
    // topo e barra de progresso
    const topbar = $("#topbar");
    const progress = $("#progress");
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        topbar.classList.toggle("is-scrolled", window.scrollY > 20);
        const max = document.documentElement.scrollHeight - window.innerHeight;
        progress.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // brilho que segue o cursor
    document.addEventListener("pointermove", (e) => {
      const card = e.target.closest && e.target.closest(".spot");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", e.clientX - r.left + "px");
      card.style.setProperty("--my", e.clientY - r.top + "px");
    }, { passive: true });

    // atraso em cascata para itens irmãos que entram juntos
    $$(".bento, .concepts, .contracts, .tech, .team, .kpis, .dash, .about, .road, .stats").forEach((group) => {
      $$(":scope > .reveal, :scope > *", group).forEach((el, i) => el.style.setProperty("--d", Math.min(i, 8) * 0.07 + "s"));
    });

    // números que contam
    const counter = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { countUp(en.target); counter.unobserve(en.target); } });
    }, { threshold: 0.6 });
    $$("[data-count]").forEach((el) => counter.observe(el));

    bindJourney();
    bindConcepts();
    bindPace();
    bindRace();

    const menu = $("#menuBtn");
    const nav = $("#nav");
    menu.addEventListener("click", () => {
      const open = menu.getAttribute("aria-expanded") !== "true";
      menu.setAttribute("aria-expanded", String(open));
      nav.classList.toggle("is-open", open);
    });
    $$("#nav a").forEach((a) => a.addEventListener("click", () => { menu.setAttribute("aria-expanded", "false"); nav.classList.remove("is-open"); }));

    // scroll spy
    const links = $$("#nav a");
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) links.forEach((l) => l.classList.toggle("is-active", l.getAttribute("href") === "#" + en.target.id));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    ["como-funciona", "comparativo", "simulador", "dashboard", "historico", "transparencia", "sobre"].forEach((id) => spy.observe(document.getElementById(id)));

    // reveal
    const rev = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); rev.unobserve(en.target); } });
    }, { threshold: 0.12 });
    const observeReveals = () => $$(".reveal:not(.is-in)").forEach((el) => rev.observe(el));
    observeReveals();
    window.__observeReveals = observeReveals;

    // barra dos 60 s
    const bar = $("#sixtyBar");
    new IntersectionObserver((entries, obs) => {
      if (entries[0].isIntersecting) {
        $$(".seg", bar).forEach((s, i) => setTimeout(() => (s.style.width = s.dataset.w + "%"), i * 150));
        obs.disconnect();
      }
    }, { threshold: 0.4 }).observe(bar);

    // carrossel do hero
    const imgs = $$("#heroScreens img");
    let idx = 0;
    if (!reduceMotion) {
      setInterval(() => {
        imgs[idx].classList.remove("is-active");
        idx = (idx + 1) % imgs.length;
        imgs[idx].classList.add("is-active");
      }, 2600);
    }

    // abas do fluxograma
    $$(".flow-tab").forEach((b) => b.addEventListener("click", () => transition(() => {
      $$(".flow-tab").forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-selected", String(x === b)); });
      $("#flow-compra").hidden = b.dataset.flow !== "compra";
      $("#flow-venda").hidden = b.dataset.flow !== "venda";
      $$("#flow-" + b.dataset.flow + ".reveal").forEach((el) => el.classList.add("is-in"));
    })));

    // abas do simulador
    // As abas respondem sempre. Durante uma execução, a atual é concluída na hora e depois a aba troca.
    $$(".sim-tab").forEach((b) => b.addEventListener("click", async () => {
      if (b.classList.contains("is-active")) return;
      if (running && currentRun) {
        pace.skip = true;
        pace.paused = false;
        releaseWaiters();
        await currentRun.catch(() => {});
      }
      switchSimTab(b);
    }));
    const switchSimTab = (b) => transition(() => {
      $$(".sim-tab").forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-selected", String(x === b)); });
      $("#buyForm").hidden = b.dataset.tab !== "comprar";
      $("#sellForm").hidden = b.dataset.tab !== "vender";
      if (b.dataset.tab === "vender") renderSellPicker();
      if (!running) {
        renderPhases(b.dataset.tab === "vender" ? SELL_PHASES : BUY_PHASES);
        resetActors();
        setCaption(b.dataset.tab === "vender"
          ? "Escolha o que vender e a quantidade. A frase de autorização aparece no formulário, e aqui você acompanha o caminho até o Pix de volta."
          : "Escolha o ativo, o valor e um cenário, e toque em “Pagar com Pix e simular”. Aqui aparece, sem termos técnicos, o que está acontecendo a cada momento.");
      }
    });

    // compra
    $("#assetPicker").addEventListener("click", (e) => {
      const btn = e.target.closest(".asset");
      if (!btn || running) return;
      buyAsset = btn.dataset.asset;
      renderBuyPicker();
      renderBuyQuote();
    });
    $("#quickAmounts").innerHTML = ["100.00", "510.00", "1000.00", "5000.00"].map((v) => `<button type="button" data-v="${v}">${fmtBrl(v)}</button>`).join("");
    $("#quickAmounts").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || running) return;
      $("#buyAmount").value = M.formatMoney(b.dataset.v);
      renderBuyQuote();
    });
    $("#buyAmount").addEventListener("input", renderBuyQuote);
    $("#buyForm").addEventListener("submit", startBuy);

    // venda
    $("#sellPicker").addEventListener("click", (e) => {
      const btn = e.target.closest(".asset");
      if (!btn || btn.disabled || running) return;
      sellAsset = btn.dataset.asset;
      renderSellPicker();
    });
    $("#sellQuick").innerHTML = [25, 50, 100].map((p) => `<button type="button" data-p="${p}">${p === 100 ? "Tudo" : p + "%"}</button>`).join("");
    $("#sellQuick").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b && !running) setSellFraction(Number(b.dataset.p));
    });
    $("#sellAmount").addEventListener("input", renderSellIntent);
    $$('input[name="sellMode"]').forEach((r) => r.addEventListener("change", updateSellMode));
    // Sempre começa em "Venda normal", mesmo que o navegador tente restaurar a escolha anterior.
    window.addEventListener("pageshow", () => { $("#sellNormal").checked = true; updateSellMode(); });
    $("#sellNormal").checked = true;
    updateSellMode();
    $("#sellForm").addEventListener("submit", startSell);

    // histórico
    $$(".filter").forEach((b) => b.addEventListener("click", () => {
      filter = b.dataset.filter;
      $$(".filter").forEach((x) => x.classList.toggle("is-active", x === b));
      renderHistory();
    }));
    $("#historyTable").addEventListener("click", (e) => {
      const b = e.target.closest("[data-op]");
      if (b) openOp(b.dataset.op);
    });
    const dlg = $("#opModal");
    $("#opModalClose").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

    // dashboard
    $("#resetDemo").addEventListener("click", async () => {
      if (running) return;
      if (!confirm("Apagar as operações deste navegador e recomeçar com os exemplos?")) return;
      state = blank();
      tamperBackup = null;
      $("#tamperChain").textContent = "Simular adulteração";
      $("#chainResult").textContent = "";
      await seed();
      renderAll();
    });

    // transparência
    $("#verifyChain").addEventListener("click", verifyChain);
    $("#tamperChain").addEventListener("click", tamperChain);
  }

  // =========================================================
  // Início
  // =========================================================
  async function init() {
    renderStatic();
    renderBuyPicker();
    renderScenarioSelect();
    renderBuyQuote();
    renderContracts();
    bindPage();
    $("#simScreen").innerHTML = `<div class="ui-banner">Demonstração: dinheiro fictício, Pix simulado e rede de teste</div>${UI.face("Cota no Pix", "Escolha um ativo, um valor e um cenário. Depois toque em \"Pagar com Pix e simular\".")}`;
    renderPhases(BUY_PHASES);
    await seed();
    renderAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
