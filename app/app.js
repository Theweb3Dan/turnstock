"use strict";
/* =====================================================================
   TurnStock — demo app
   ---------------------------------------------------------------------
   CONFIG — deployed contract reference
   TurnStockCircle IS deployed to Base Sepolia and its address (plus the
   token addresses) is set below — see DEPLOYMENT.md for the full record
   and Basescan links. The page itself still runs in DEMO MODE: the full
   circle is simulated locally in the browser, mirroring the contract
   rules exactly. No fake live connection is ever shown — the banner
   states the contract address plainly and notes that live reading is
   not enabled in this build.
   ===================================================================== */
const CONFIG = {
  contractAddress: "0x2af7E7eCe6bF5b79BE515ce80F7092524d57270e", // TurnStockCircle — deployed to Base Sepolia 1 Dec 2026 (see DEPLOYMENT.md)
  rpcUrl: "https://sepolia.base.org",
  chainId: 84532, // Base Sepolia
  chainName: "Base Sepolia",
  contributionTokenAddress: "0xc011C08698eF7149C240A0eAB0BCEb9E04188E57", // test USDC (MockERC20) — deployed
  stockTokenAddresses: {
    tNVDA: "0x3B9c6814CB2F681556C2938032278AA8862bFD97",
    tAAPL: "0xce98E2f5c07E7332a5Df32fC2Db6f97A26B3005A",
    tTSLA: "0x48547a830F055Cc8C8DE08cd01487Bd786a8B428",
    tGOOGL: "0x0F15f45ef7Db40C6CeEEbC6b90109Cd0dAa4A969",
    tMETA: "0x2DFE678a259e584990F59EbCa5eCa8eF4FA328e2",
  },
  // Minimal ABI for the future read path (matches contracts/TurnStockCircle.sol)
  circleAbi: [
    "function memberCount() view returns (uint256)",
    "function members(uint256) view returns (address wallet, address stockToken)",
    "function currentRound() view returns (uint256)",
    "function complete() view returns (bool)",
    "function contributionAmount() view returns (uint256)",
    "function contributionsThisRound() view returns (uint256)",
    "function hasContributed(uint256 round, address member) view returns (bool)",
    "function memberOnTurn() view returns (address wallet, address stockToken)",
    "function referencePrice(address stockToken) view returns (uint256)",
    "event Contributed(uint256 indexed round, address indexed member, uint256 amount)",
    "event PaidOut(uint256 indexed round, address indexed member, address indexed stockToken, uint256 stockAmount, uint256 potAmount)",
    "event CircleCompleted()",
  ],
};

/* ---------------------------------------------------------------------
   Demo data — mirrors test/TurnStockCircle.test.js and scripts/deploy.js:
   5 members · 100 tUSDC per member per round · pot 500 tUSDC ·
   demo NAV 200 tUSDC per whole stock token · payout = 500 / 200 = 2.5
   Member wallets are the deploy script's placeholders (0x…01–0x…05).
   --------------------------------------------------------------------- */
const CONTRIBUTION = 100; // tUSDC, exact — the contract rejects any other amount
const START_BALANCE = 500; // tUSDC per member (5 rounds × 100), as in the tests
const MEMBERS = [
  { name: "Ada",   wallet: "0x0000000000000000000000000000000000000001", stock: "tNVDA",  stockName: "Test NVIDIA",   nav: 200, acc: "#76b900", accText: "#aee63f", accDim: "rgba(118,185,0,.16)" },
  { name: "Bola",  wallet: "0x0000000000000000000000000000000000000002", stock: "tAAPL",  stockName: "Test Apple",    nav: 200, acc: "#29b6f6", accText: "#7dd3fc", accDim: "rgba(41,182,246,.16)" },
  { name: "Chidi", wallet: "0x0000000000000000000000000000000000000003", stock: "tTSLA",  stockName: "Test Tesla",    nav: 200, acc: "#e82127", accText: "#ff7a7e", accDim: "rgba(232,33,39,.16)" },
  { name: "Dara",  wallet: "0x0000000000000000000000000000000000000004", stock: "tGOOGL", stockName: "Test Alphabet", nav: 200, acc: "#f9a825", accText: "#ffcf4d", accDim: "rgba(249,168,37,.16)" },
  { name: "Efe",   wallet: "0x0000000000000000000000000000000000000005", stock: "tMETA",  stockName: "Test Meta",     nav: 200, acc: "#8b5cf6", accText: "#b7a6ff", accDim: "rgba(139,92,246,.18)" },
];
/* Apply a member's stock accent as CSS custom properties on an element,
   so orbit nodes, cards, table rows and results all share the colour. */
function setAccent(el, m) {
  el.style.setProperty("--acc", m.acc);
  el.style.setProperty("--acc-text", m.accText);
  el.style.setProperty("--acc-dim", m.accDim);
}
const OUTSIDER = { name: "A non-member", wallet: "0x0000000000000000000000000000000000000006" };

/* ---------------------------------------------------------------------
   Core demo state machine — mirrors TurnStockCircle's rules and uses
   the contract's own revert strings. Pure JS: no DOM in here, so it
   can be executed headlessly (Node) for verification.
   --------------------------------------------------------------------- */
function createDemo() {
  const s = {
    round: 0, // 0-based, mirrors currentRound — also the turn member's index
    complete: false,
    contributed: MEMBERS.map(() => false),
    contributionsThisRound: 0,
    balances: MEMBERS.map(() => START_BALANCE), // tUSDC
    holdings: MEMBERS.map(() => 0), // stock tokens received
    payouts: [], // {round, member, stock, stockAmount, potAmount}
    log: [], // {kind, text}
  };
  pushLog(s, "create", `CircleCreated — 5 members, contribution fixed at ${CONTRIBUTION} tUSDC. Rotation is locked: ${MEMBERS.map((m) => m.name).join(" → ")}.`);
  for (const m of MEMBERS) pushLog(s, "price", `ReferencePriceSet — demo NAV for ${m.stock} set to ${m.nav} tUSDC per whole token.`);
  pushLog(s, "story", `Round 1 of 5 begins — ${MEMBERS[0].name}'s turn. The pot is empty and waiting.`);
  return s;
}
function pushLog(s, kind, text) { s.log.push({ kind, text }); }
function potOf(s) { return s.contributionsThisRound * CONTRIBUTION; }
function fmtStock(n) { return Number(n.toFixed(4)).toString(); }

/* contribute(state, who, amount) — who is a member index, or "outsider".
   Check order matches the contract: complete → member → amount → double. */
function contribute(s, who, amount) {
  const reject = (reason, whoName) => {
    pushLog(s, "reject", `Rejected — ${whoName} tried to contribute ${amount} tUSDC. The contract reverts: “${reason}”`);
    return { ok: false, reason };
  };
  if (s.complete) return reject("TurnStock: circle complete", who === "outsider" ? OUTSIDER.name : MEMBERS[who].name);
  if (who === "outsider") return reject("TurnStock: not a member", OUTSIDER.name);
  const m = MEMBERS[who];
  if (amount !== CONTRIBUTION) return reject("TurnStock: wrong amount", m.name);
  if (s.contributed[who]) return reject("TurnStock: already contributed this round", m.name);

  s.contributed[who] = true;
  s.contributionsThisRound += 1;
  s.balances[who] -= amount;
  pushLog(s, "contribute", `Round ${s.round + 1} — ${m.name} contributed ${amount} tUSDC. Pot now ${potOf(s)} / ${CONTRIBUTION * MEMBERS.length} tUSDC (${s.contributionsThisRound} of ${MEMBERS.length} in).`);
  if (s.contributionsThisRound === MEMBERS.length) {
    pushLog(s, "story", `The pot is full. ${MEMBERS[s.round].name}'s payout is unlocked — ${fmtStock((CONTRIBUTION * MEMBERS.length) / MEMBERS[s.round].nav)} ${MEMBERS[s.round].stock} is waiting.`);
  }
  return { ok: true };
}

/* payout(state) — only when the round is full; pays stock to the turn member only. */
function payout(s) {
  const reject = (reason) => {
    pushLog(s, "reject", `Rejected — payout attempted early. The contract reverts: “${reason}”`);
    return { ok: false, reason };
  };
  if (s.complete) return reject("TurnStock: circle complete");
  if (s.contributionsThisRound !== MEMBERS.length) return reject("TurnStock: round not fully funded");

  const idx = s.round;
  const m = MEMBERS[idx];
  const pot = CONTRIBUTION * MEMBERS.length;
  const stockAmount = pot / m.nav; // pot × 10^decimals / price, in whole tokens
  s.holdings[idx] += stockAmount;
  s.payouts.push({ round: idx, member: idx, stock: m.stock, stockAmount, potAmount: pot });
  pushLog(s, "payout", `PaidOut — Round ${idx + 1}: ${m.name} received ${fmtStock(stockAmount)} ${m.stock} (pot ${pot} tUSDC ÷ demo NAV ${m.nav}). Paid in stock, not cash — exactly as the contract does.`);

  s.contributed = MEMBERS.map(() => false);
  s.contributionsThisRound = 0;
  s.round += 1;
  if (s.round === MEMBERS.length) {
    s.complete = true;
    pushLog(s, "complete", `CircleCompleted — a full cycle. All 5 members contributed ${START_BALANCE} tUSDC each, and every member received stock exactly once. Nobody took cash out.`);
  } else {
    pushLog(s, "story", `Round ${s.round + 1} of 5 begins — ${MEMBERS[s.round].name}'s turn. Rotation moves on; nobody can rewrite it.`);
  }
  return { ok: true, member: idx, stockAmount };
}

/* Export the core for headless verification (no effect in the browser). */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { CONFIG, CONTRIBUTION, START_BALANCE, MEMBERS, OUTSIDER, createDemo, contribute, payout, potOf, fmtStock };
}

/* =====================================================================
   Browser UI (only runs in a real DOM)
   ===================================================================== */
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  let state = createDemo();
  let lastPayout = null;

  const shortWallet = (w) => w.slice(0, 6) + "…" + w.slice(-4);
  const fmtInt = (n) => n.toLocaleString("en-US");

  function init() {
    // Mode banner — plain about what mode this page is in.
    if (CONFIG.contractAddress) {
      $("mode-text").innerHTML =
        "<strong>CONTRACT CONFIGURED</strong> — " + CONFIG.contractAddress +
        " on " + CONFIG.chainName + ". Live wallet reading is not enabled in this demo build, so the circle below still runs in local demo mode.";
    }
    renderPrices();
    bind();
    render();
  }

  function bind() {
    $("payout-btn").addEventListener("click", () => {
      const r = payout(state);
      if (r.ok) {
        lastPayout = r;
        celebrate(r);
      }
      render();
    });
    $("reset-btn").addEventListener("click", () => {
      state = createDemo();
      lastPayout = null;
      $("payout-celebration").hidden = true;
      render();
    });
    $("outsider-btn").addEventListener("click", () => {
      contribute(state, "outsider", readAmount());
      render();
    });
  }

  function readAmount() {
    const v = parseInt($("amount-input").value, 10);
    return Number.isFinite(v) ? v : NaN;
  }

  function celebrate(r) {
    const m = MEMBERS[r.member];
    const cel = $("payout-celebration");
    cel.hidden = false;
    cel.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = "🎉 Payout delivered — in stock, not cash";
    const line = document.createElement("div");
    line.innerHTML = "";
    const span = document.createElement("span");
    span.className = "cel-num";
    span.textContent = fmtStock(r.stockAmount) + " " + m.stock;
    line.append(m.name + " received ", span, " into their wallet.");
    setAccent(cel, m);
    cel.append(strong, document.createElement("br"), line);
    requestAnimationFrame(() => {
      const node = document.querySelector('.orbit-node[data-idx="' + r.member + '"]');
      if (node) { node.classList.add("celebrate"); setTimeout(() => node.classList.remove("celebrate"), 1000); }
    });
  }

  function renderPrices() {
    const tbody = document.querySelector("#prices-table tbody");
    tbody.innerHTML = "";
    for (const m of MEMBERS) {
      const tr = document.createElement("tr");
      setAccent(tr, m);
      const full = fmtStock((CONTRIBUTION * MEMBERS.length) / m.nav);
      for (const txt of [m.stock, m.nav + " tUSDC", full + " " + m.stock]) {
        const td = document.createElement("td"); td.textContent = txt; tr.append(td);
      }
      tbody.append(tr);
    }
  }

  function render() {
    const s = state;
    const turnIdx = s.complete ? -1 : s.round;
    const pot = potOf(s);

    // Stats
    $("stat-round").innerHTML = s.complete ? "Done" : (s.round + 1) + " <small>/ 5</small>";
    $("stat-turn").textContent = s.complete ? "—" : MEMBERS[turnIdx].name;
    $("stat-pot").innerHTML = fmtInt(pot) + " <small>/ 500 tUSDC</small>";
    $("stat-count").innerHTML = s.contributionsThisRound + " <small>/ 5 members</small>";
    $("stat-paid").innerHTML = s.payouts.length + " <small>/ 5 members</small>";
    $("pot-fill").style.width = (pot / (CONTRIBUTION * MEMBERS.length)) * 100 + "%";

    renderOrbit(s, turnIdx, pot);
    renderMembers(s, turnIdx);
    renderPayoutPanel(s, turnIdx, pot);
    renderResults(s);
    renderLog(s);
  }

  function renderOrbit(s, turnIdx, pot) {
    const orbit = $("orbit");
    orbit.querySelectorAll(".orbit-node").forEach((n) => n.remove());
    MEMBERS.forEach((m, i) => {
      const angle = (-90 + i * 72) * (Math.PI / 180);
      const x = 50 + 39 * Math.cos(angle), y = 50 + 39 * Math.sin(angle);
      const node = document.createElement("div");
      setAccent(node, m);
      node.className = "orbit-node" + (i === turnIdx ? " is-turn" : "") + (s.contributed[i] ? " has-in" : "") + (s.holdings[i] > 0 ? " is-paid" : "");
      node.dataset.idx = i;
      node.style.left = x + "%"; node.style.top = y + "%";
      const stateTxt = s.holdings[i] > 0 ? "✓ got " + m.stock : i === turnIdx ? "★ THEIR TURN" : s.contributed[i] ? "✓ contributed" : "waiting";
      node.innerHTML = "";
      const n1 = document.createElement("span"); n1.className = "node-name"; n1.textContent = m.name;
      const n2 = document.createElement("span"); n2.className = "node-stock"; n2.textContent = m.stock;
      const n3 = document.createElement("span"); n3.className = "node-state"; n3.textContent = stateTxt;
      node.append(n1, n2, n3);
      orbit.append(node);
    });
    $("orbit-pot").textContent = fmtInt(pot);
    $("orbit-turn").textContent = s.complete ? "Cycle complete" : "Round " + (s.round + 1) + " · " + MEMBERS[turnIdx].name + "'s turn";
    $("orbit-caption").innerHTML = s.complete
      ? "<strong>Full cycle complete.</strong> Every member received stock exactly once."
      : s.contributionsThisRound === MEMBERS.length
        ? "<strong>Pot full.</strong> " + MEMBERS[turnIdx].name + "'s stock payout is unlocked below."
        : turnIdx >= 0
          ? "This round pays <strong>" + MEMBERS[turnIdx].name + "</strong> in <strong>" + MEMBERS[turnIdx].stock + "</strong> — " + s.contributionsThisRound + " of 5 contributions in."
          : "";
  }

  function renderMembers(s, turnIdx) {
    const wrap = $("members");
    wrap.innerHTML = "";
    MEMBERS.forEach((m, i) => {
      const card = document.createElement("article");
      setAccent(card, m);
      card.className = "member" + (i === turnIdx ? " is-turn" : "") + (s.holdings[i] > 0 ? " is-paid" : "");
      const top = document.createElement("div"); top.className = "member-top";
      const pos = document.createElement("span"); pos.className = "member-pos"; pos.textContent = "POSITION " + (i + 1) + " / 5";
      top.append(pos);
      if (i === turnIdx) { const b = document.createElement("span"); b.className = "turn-badge"; b.textContent = "★ THEIR TURN"; top.append(b); }
      else if (s.holdings[i] > 0) { const b = document.createElement("span"); b.className = "paid-badge"; b.textContent = "✓ PAID IN STOCK"; top.append(b); }
      const h = document.createElement("h3"); h.textContent = m.name;
      const w = document.createElement("div"); w.className = "wallet"; w.textContent = shortWallet(m.wallet);
      const pick = document.createElement("p"); pick.className = "stock-pick";
      pick.append("Chosen stock: "); const st = document.createElement("strong"); st.textContent = m.stock; pick.append(st);
      const bal = document.createElement("p"); bal.className = "balances";
      bal.innerHTML = "";
      const b1 = document.createElement("b"); b1.textContent = fmtInt(s.balances[i]) + " tUSDC";
      const b2 = document.createElement("b"); b2.textContent = fmtStock(s.holdings[i]) + " " + m.stock;
      bal.append("Balance: ", b1, document.createElement("br"), "Stocks held: ", b2);
      const status = document.createElement("p");
      status.className = "status-line " + (s.contributed[i] ? "in" : "waiting");
      status.textContent = s.complete ? "Cycle complete" : s.contributed[i] ? "✓ Contributed this round" : "Not yet contributed this round";
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "btn" + (s.complete || s.contributed[i] ? " done" : " primary");
      btn.textContent = s.complete ? "Cycle complete ✓" : s.contributed[i] ? "✓ Contributed" : "Contribute 100 tUSDC";
      btn.disabled = s.complete || s.contributed[i];
      btn.addEventListener("click", () => { contribute(state, i, readAmount()); render(); });
      card.append(top, h, w, pick, bal, status, btn);
      wrap.append(card);
    });
  }

  function renderPayoutPanel(s, turnIdx, pot) {
    const btn = $("payout-btn"), reason = $("payout-reason"), fig = $("payout-figure");
    if (s.complete) {
      fig.style.removeProperty("--acc"); fig.style.removeProperty("--acc-text"); fig.style.removeProperty("--acc-dim");
      fig.textContent = "Circle complete — all 5 payouts delivered in stock.";
      btn.disabled = true; btn.textContent = "Circle complete ✓";
      reason.textContent = "Nothing left to pay out — every member received stock exactly once.";
      reason.className = "payout-reason ready";
      return;
    }
    const m = MEMBERS[turnIdx];
    const amount = fmtStock((CONTRIBUTION * MEMBERS.length) / m.nav);
    setAccent(fig, m);
    fig.innerHTML = "";
    const span = document.createElement("span"); span.className = "big-num"; span.textContent = amount + " " + m.stock;
    fig.append(span, document.createTextNode("  →  " + m.name + "  (pot " + fmtInt(CONTRIBUTION * MEMBERS.length) + " tUSDC ÷ NAV " + m.nav + ")"));
    const full = s.contributionsThisRound === MEMBERS.length;
    btn.disabled = !full;
    btn.textContent = full ? "Pay out " + amount + " " + m.stock + " to " + m.name : "Pay out in stock";
    reason.textContent = full
      ? "Round is fully funded — payout is unlocked."
      : "Locked — " + s.contributionsThisRound + " of 5 members in. The contract would revert: “TurnStock: round not fully funded”.";
    reason.className = "payout-reason" + (full ? " ready" : "");
  }

  function renderResults(s) {
    const wrap = $("results");
    wrap.innerHTML = "";
    MEMBERS.forEach((m, i) => {
      const d = document.createElement("div");
      setAccent(d, m);
      d.className = "result" + (s.holdings[i] > 0 ? "" : " empty");
      const name = document.createElement("div"); name.className = "r-name"; name.textContent = m.name;
      const stock = document.createElement("div"); stock.className = "r-stock";
      stock.textContent = s.holdings[i] > 0 ? fmtStock(s.holdings[i]) + " " + m.stock : "— " + m.stock;
      const sub = document.createElement("div"); sub.className = "r-sub";
      sub.textContent = s.holdings[i] > 0
        ? "Received in Round " + (s.payouts.find((p) => p.member === i).round + 1) + " · contributed " + fmtInt(START_BALANCE - s.balances[i]) + " tUSDC so far"
        : "Waiting for their turn · contributed " + fmtInt(START_BALANCE - s.balances[i]) + " tUSDC so far";
      d.append(name, stock, sub);
      wrap.append(d);
    });
    $("complete-banner").hidden = !s.complete;
    if (s.complete) {
      $("sum-contributed").textContent = fmtInt(MEMBERS.length * START_BALANCE);
      $("sum-payouts").textContent = s.payouts.length;
      $("sum-stock").textContent = fmtStock(s.holdings.reduce((a, b) => a + b, 0));
    }
  }

  function renderLog(s) {
    const ol = $("log");
    ol.innerHTML = "";
    s.log.forEach((entry, i) => {
      const li = document.createElement("li");
      li.className = "evt-" + entry.kind;
      const n = document.createElement("span"); n.className = "log-n"; n.textContent = String(i + 1).padStart(2, "0");
      const body = document.createElement("span"); body.className = "log-body"; body.textContent = entry.text;
      li.append(n, body);
      ol.append(li);
    });
    ol.scrollTop = ol.scrollHeight;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
