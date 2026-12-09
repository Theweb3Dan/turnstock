/* TurnStock — wallet-connect public circles on Base Sepolia.
   Reads chain state via public RPC (works without a wallet);
   writes go through the visitor's injected wallet (MetaMask / Coinbase).
   Test tokens only — not real securities, not investment advice. */

const CONFIG = {
  chainId: 84532,
  chainIdHex: "0x14a34",
  rpcUrl: "https://sepolia.base.org",
  explorer: "https://sepolia.basescan.org",
  factory: "0x9e967B7208099156dd7F721b844b28d1A484E752",
  tUSDC: "0xc011C08698eF7149C240A0eAB0BCEb9E04188E57",
  stocks: [
    { symbol: "tNVDA", name: "Test NVIDIA", address: "0x3B9c6814CB2F681556C2938032278AA8862bFD97", color: "#76b900" },
    { symbol: "tAAPL", name: "Test Apple", address: "0xce98E2f5c07E7332a5Df32fC2Db6f97A26B3005A", color: "#29b6f6" },
    { symbol: "tTSLA", name: "Test Tesla", address: "0x48547a830F055Cc8C8DE08cd01487Bd786a8B428", color: "#e82127" },
    { symbol: "tGOOGL", name: "Test Alphabet", address: "0x0F15f45ef7Db40C6CeEEbC6b90109Cd0dAa4A969", color: "#f9a825" },
    { symbol: "tMETA", name: "Test Meta", address: "0x2DFE678a259e584990F59EbCa5eCa8eF4FA328e2", color: "#8b5cf6" },
  ],
};

const FACTORY_ABI = [
  "function circleCount() view returns (uint256)",
  "function getCircle(uint256) view returns (address creator, uint256 size, uint256 contribution, uint256 currentRound, uint256 contributionsThisRound, bool started, bool complete, uint256 memberCount)",
  "function getMembers(uint256) view returns (address[] wallets, address[] chosenStocks)",
  "function hasContributed(uint256, uint256, address) view returns (bool)",
  "function isMember(uint256, address) view returns (bool)",
  "function referencePrice(address) view returns (uint256)",
  "function createCircle(uint256 size, uint256 contribution) returns (uint256)",
  "function join(uint256 circleId, address stockToken)",
  "function contribute(uint256 circleId)",
  "function payout(uint256 circleId)",
  "event CircleCreated(uint256 indexed circleId, address indexed creator, uint256 size, uint256 contribution)",
  "event MemberJoined(uint256 indexed circleId, address indexed member, address indexed stockToken, uint256 seat)",
  "event CircleStarted(uint256 indexed circleId)",
  "event Contributed(uint256 indexed circleId, uint256 indexed round, address indexed member, uint256 amount)",
  "event PaidOut(uint256 indexed circleId, uint256 indexed round, address indexed member, address stockToken, uint256 stockAmount, uint256 potAmount)",
  "event CircleCompleted(uint256 indexed circleId)",
  "event ReferencePriceSet(address indexed stockToken, uint256 price)",
];
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
  "function mint(address, uint256)",
];

const readProvider = new ethers.JsonRpcProvider(CONFIG.rpcUrl);
const factoryRead = new ethers.Contract(CONFIG.factory, FACTORY_ABI, readProvider);
const stockByAddress = Object.fromEntries(CONFIG.stocks.map((s) => [s.address.toLowerCase(), s]));

let wallet = null; // { provider, signer, address, factory, tUSDC }
let circlesCache = [];

const $ = (id) => document.getElementById(id);
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const fmtUSDC = (v) => ethers.formatUnits(v, 6).replace(/\.0+$/, "");
const fmtStock = (v) => {
  const n = Number(ethers.formatUnits(v, 18));
  return n === 0 ? "0" : n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
};

function toast(msg, isError = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (isError ? " error" : "");
  t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => (t.hidden = true), 6000);
}

/* Map any wallet/RPC/contract failure to plain English. Raw library
   strings (e.g. ethers' "could not coalesce error", which is what
   MetaMask mobile produces when a send fails for lack of gas) must
   never reach the user. The original error goes to the console. */
const GAS_MSG =
  "You need a little Base Sepolia test ETH for gas first — tap a faucet link in step 1 above, then try again.";

function friendlyError(e) {
  console.error(e);
  const codes = [e?.code, e?.info?.error?.code, e?.error?.code, e?.cause?.code];
  const text = [
    e?.shortMessage, e?.reason, e?.message,
    e?.info?.error?.message, e?.error?.message, e?.cause?.message,
  ].filter(Boolean).join(" | ");

  // User said no in the wallet (EIP-1193 4001 / ethers ACTION_REJECTED).
  if (codes.includes(4001) || codes.includes("ACTION_REJECTED") ||
      /user (rejected|denied)|rejected the request|user cancelled|user canceled/i.test(text))
    return "Cancelled in your wallet — nothing was sent.";

  // No (or not enough) test ETH to pay gas.
  if (codes.includes("INSUFFICIENT_FUNDS") ||
      /insufficient funds|not enough.*(eth|balance).*gas|gas required exceeds/i.test(text))
    return GAS_MSG;

  // Wallet on the wrong chain.
  if (codes.includes(4902) || codes.includes("NETWORK_ERROR") ||
      /wrong network|unrecognized chain|underlying network changed|chain.*mismatch|network.*changed/i.test(text))
    return "Your wallet is on the wrong network — switch it to Base Sepolia, then try again.";

  // Known contract reverts, in plain English.
  const reason = (e?.reason || "").replace(/^TurnStock:\s*/, "");
  const reverts = {
    "already contributed this round": "You've already contributed this round ✓",
    "already a member": "You're already in this circle ✓",
    "circle full": "That circle just filled up — refresh to see the latest circles.",
    "circle already started": "That circle has already started — refresh to see the latest circles.",
    "circle complete": "That circle is already complete ✓",
    "circle not started": "That circle hasn't started yet — it begins when every seat is taken.",
    "not a member": "Only members of this circle can do that.",
    "round not fully funded": "The pot isn't full yet — payout opens once everyone has contributed.",
    "unknown stock token": "Please pick one of the listed stocks, then try again.",
  };
  if (reverts[reason]) return reverts[reason];
  if (/balance too low/i.test(text))
    return "You don't have enough tUSDC — tap 'Get 1,000 test tUSDC' in step 2 above, then try again.";
  if (codes.includes("CALL_EXCEPTION") || reason)
    return "That transaction can't go through right now — the circle's state may have changed. Refresh and try again.";

  // RPC / connectivity trouble.
  if (codes.includes("SERVER_ERROR") || codes.includes("TIMEOUT") ||
      codes.includes("NETWORK_ERROR") ||
      /failed to fetch|network|timeout|timed out|connection|rate limit|too many requests|502|503|504/i.test(text))
    return "Network hiccup reaching Base Sepolia — check your connection and try again.";

  // Anything else (including undecodable wallet errors): friendly,
  // with the most common real cause named.
  return "Something went wrong sending that transaction. If your wallet has no Base Sepolia test ETH for gas, grab some from a faucet in step 1 above — then try again.";
}

/* ------------------------------------------------------------ sharing */

/* Pre-filled X post intent. The share loop is how a testnet app with
   no ad budget gets real users: every member invites the next seat. */
const APP_URL = "https://turnstock-app.netlify.app";
const shareIntent = (text) =>
  "https://twitter.com/intent/tweet?text=" + encodeURIComponent(text) +
  "&url=" + encodeURIComponent(APP_URL);
const SHARE_GENERAL =
  "I just found TurnStock 🌀 — an ajo/esusu savings circle on @base where nobody takes cash out: every payout lands as tokenised stock. Live on Base Sepolia, free test funds, seats open 👇";
const SHARE_JOINED =
  "I just took a seat in a TurnStock ajo circle 🌀 — we save together and every payout lands as tokenised stock in our own wallets, no cash out. Live on @base Sepolia with free test funds. Come take a seat 👇";
const SHARE_CREATED =
  "I just started a TurnStock ajo circle 🌀 — save together, and every payout lands as tokenised stock instead of cash. Live on @base Sepolia with free test funds. Take a seat in my circle 👇";

/* After joining/creating, turn the hero share button into the moment:
   relabel it, point it at the joined/created text, bring it into view. */
function promptShare(text, label) {
  const btn = $("share-btn");
  if (!btn) return;
  btn.href = shareIntent(text);
  btn.textContent = label;
  btn.classList.add("share-hot");
  btn.scrollIntoView({ behavior: "smooth", block: "center" });
}

/* ------------------------------------------------------------ wallet */

async function connectWallet() {
  if (!window.ethereum) {
    /* Most X traffic is mobile, inside an in-app browser with no
       injected wallet. Send those visitors into the MetaMask app
       browser, where the wallet exists, instead of a dead end. */
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      toast("Opening TurnStock inside MetaMask…");
      location.href = "https://metamask.app.link/dapp/turnstock-app.netlify.app";
      return;
    }
    toast("No wallet found. Install MetaMask or Coinbase Wallet, then refresh.", true);
    return;
  }
  try {
    await window.ethereum.request({ method: "eth_requestAccounts" });
    await ensureBaseSepolia();
    const provider = new ethers.BrowserProvider(window.ethereum);
    const signer = await provider.getSigner();
    const address = await signer.getAddress();
    wallet = {
      provider,
      signer,
      address,
      factory: new ethers.Contract(CONFIG.factory, FACTORY_ABI, signer),
      tUSDC: new ethers.Contract(CONFIG.tUSDC, ERC20_ABI, signer),
    };
    $("connect-btn").hidden = true;
    $("wallet-info").hidden = false;
    $("wallet-addr").textContent = short(address);
    $("wallet-note").textContent = "Connected · Base Sepolia";
    $("faucet-btn").disabled = false;
    $("create-btn").disabled = false;
    toast("Wallet connected: " + short(address));
    await refreshAll();
  } catch (e) {
    toast(friendlyError(e), true);
  }
}

async function ensureBaseSepolia() {
  const current = await window.ethereum.request({ method: "eth_chainId" });
  if (current === CONFIG.chainIdHex) return;
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: CONFIG.chainIdHex }],
    });
  } catch (e) {
    if (e.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: CONFIG.chainIdHex,
          chainName: "Base Sepolia",
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: [CONFIG.rpcUrl],
          blockExplorerUrls: [CONFIG.explorer],
        }],
      });
    } else {
      throw e;
    }
  }
}

async function refreshBalances() {
  if (!wallet) return;
  const [eth, usdc] = await Promise.all([
    readProvider.getBalance(wallet.address),
    new ethers.Contract(CONFIG.tUSDC, ERC20_ABI, readProvider).balanceOf(wallet.address),
  ]);
  $("wallet-balances").innerHTML =
    `<span>${Number(ethers.formatEther(eth)).toFixed(4)} ETH</span>` +
    `<span>${fmtUSDC(usdc)} tUSDC</span>`;
  /* Zero gas is the #1 first-user dead end (Daniel hit it himself):
     spotlight the faucet step until the wallet holds some test ETH,
     so nobody taps mint first and fails. */
  const noGas = eth === 0n;
  $("gas-card")?.classList.toggle("needs-gas", noGas);
  if ($("gas-badge")) $("gas-badge").hidden = !noGas;
  if ($("faucet-hint")) $("faucet-hint").hidden = !noGas;
  for (const s of CONFIG.stocks) {
    const cell = document.querySelector(`[data-stock-balance="${s.symbol}"]`);
    if (!cell) continue;
    const bal = await new ethers.Contract(s.address, ERC20_ABI, readProvider).balanceOf(wallet.address);
    cell.textContent = fmtStock(bal) + " " + s.symbol;
  }
}

/* ------------------------------------------------------------ actions */

/* Pre-flight: catch the two failures users hit most — wrong network
   and zero gas — with guidance, instead of letting the wallet call
   fail with an undecodable error. Returns true if safe to send. */
async function preflight() {
  if (!wallet) {
    toast("Connect your wallet first, then try again.", true);
    return false;
  }
  try {
    const chainId = await window.ethereum.request({ method: "eth_chainId" });
    if (chainId !== CONFIG.chainIdHex) {
      toast("Switching your wallet to Base Sepolia…");
      await ensureBaseSepolia();
      const after = await window.ethereum.request({ method: "eth_chainId" });
      if (after !== CONFIG.chainIdHex) {
        toast("Your wallet is on the wrong network — switch it to Base Sepolia, then try again.", true);
        return false;
      }
    }
    const eth = await readProvider.getBalance(wallet.address);
    if (eth === 0n) {
      toast(GAS_MSG, true);
      return false;
    }
  } catch (e) {
    toast(friendlyError(e), true);
    return false;
  }
  return true;
}

async function runTx(label, fn) {
  if (!(await preflight())) return false;
  try {
    toast(label + " — confirm in your wallet…");
    const tx = await fn();
    toast(label + " — waiting for confirmation…");
    await tx.wait();
    toast(label + " ✓");
    await refreshAll();
    return true;
  } catch (e) {
    toast(friendlyError(e), true);
    return false;
  }
}

const faucet = () =>
  runTx("Minting 1,000 test tUSDC", () =>
    wallet.tUSDC.mint(wallet.address, ethers.parseUnits("1000", 6)));

const createCircle = async () => {
  const size = Number($("create-size").value);
  const amount = ethers.parseUnits($("create-amount").value, 6);
  const ok = await runTx("Creating your circle", () => wallet.factory.createCircle(size, amount));
  if (ok) promptShare(SHARE_CREATED, "Share your circle on X");
  return ok;
};

const joinCircle = async (id) => {
  const select = document.querySelector(`[data-join-stock="${id}"]`);
  const stock = select ? select.value : CONFIG.stocks[0].address;
  const ok = await runTx("Joining circle #" + id, () => wallet.factory.join(id, stock));
  if (ok) promptShare(SHARE_JOINED, "Share your seat on X");
  return ok;
};

async function contribute(id, amount) {
  let allowance;
  try {
    allowance = await wallet.tUSDC.allowance(wallet.address, CONFIG.factory);
  } catch (e) {
    toast(friendlyError(e), true);
    return;
  }
  if (allowance < amount) {
    const ok = await runTx("Approving tUSDC", () => wallet.tUSDC.approve(CONFIG.factory, ethers.MaxUint256));
    if (!ok) return;
  }
  return runTx("Contributing to circle #" + id, () => wallet.factory.contribute(id));
}

const payout = (id) => runTx("Paying out circle #" + id + " in stock", () => wallet.factory.payout(id));

/* ------------------------------------------------------------ rendering */

async function loadCircles() {
  const count = Number(await factoryRead.circleCount());
  const circles = [];
  for (let id = 0; id < count; id++) {
    const c = await factoryRead.getCircle(id);
    const [wallets, stocks] = await factoryRead.getMembers(id);
    const members = [];
    for (let i = 0; i < wallets.length; i++) {
      members.push({
        wallet: wallets[i],
        stock: stockByAddress[stocks[i].toLowerCase()],
        contributed: c.started && !c.complete
          ? await factoryRead.hasContributed(id, c.currentRound, wallets[i])
          : false,
        paid: c.started && i < Number(c.currentRound),
      });
    }
    circles.push({
      id,
      creator: c.creator,
      size: Number(c.size),
      contribution: c.contribution,
      currentRound: Number(c.currentRound),
      contributionsThisRound: Number(c.contributionsThisRound),
      started: c.started,
      complete: c.complete,
      members,
    });
  }
  circlesCache = circles;
  return circles;
}

function circleCard(c) {
  const me = wallet ? wallet.address.toLowerCase() : null;
  const iAmMember = me && c.members.some((m) => m.wallet.toLowerCase() === me);
  const seatsLeft = c.size - c.members.length;
  const pot = c.contribution * BigInt(c.size);
  const status = c.complete
    ? '<span class="chip done">Complete ✓</span>'
    : c.started
      ? `<span class="chip live">Round ${c.currentRound + 1} of ${c.size}</span>`
      : `<span class="chip open">${seatsLeft} seat${seatsLeft === 1 ? "" : "s"} open</span>`;

  const memberRows = c.members.map((m, i) => {
    const isTurn = c.started && !c.complete && i === c.currentRound;
    const state = c.complete || m.paid
      ? '<span class="member-state paid">paid in stock ✓</span>'
      : isTurn
        ? '<span class="member-state turn">their turn</span>'
        : c.started
          ? (m.contributed
              ? '<span class="member-state in">contributed ✓</span>'
              : '<span class="member-state waiting">waiting</span>')
          : "";
    return `<li class="member-row${isTurn ? " is-turn" : ""}" style="--acc:${m.stock.color}">
      <span class="seat">${i + 1}</span>
      <span class="member-addr mono">${short(m.wallet)}${me && m.wallet.toLowerCase() === me ? " (you)" : ""}</span>
      <span class="member-stock">${m.stock.symbol}</span>
      ${state}
    </li>`;
  }).join("");

  const emptySeats = !c.started
    ? Array.from({ length: seatsLeft }, (_, i) =>
        `<li class="member-row empty"><span class="seat">${c.members.length + i + 1}</span><span class="member-addr">open seat</span></li>`).join("")
    : "";

  let actions = "";
  if (!c.started && !iAmMember) {
    const options = CONFIG.stocks.map((s) =>
      `<option value="${s.address}">${s.symbol} — ${s.name.replace("Test ", "")}</option>`).join("");
    actions = `<div class="circle-actions">
      <label class="join-label">Your stock if you join
        <select data-join-stock="${c.id}">${options}</select>
      </label>
      <button class="btn primary" type="button" data-action="join" data-id="${c.id}" ${wallet ? "" : "disabled"}>Take a seat</button>
      ${wallet ? "" : '<span class="action-hint">Connect your wallet to join</span>'}
    </div>`;
  } else if (!c.started && iAmMember) {
    actions = `<div class="circle-actions">
      <span class="action-hint">You're in ✓ — the circle starts when every seat fills. Invite friends to take the open seats:</span>
      <a class="btn ghost small share-btn" target="_blank" rel="noopener" href="${shareIntent(SHARE_JOINED)}">Share on X</a>
    </div>`;
  } else if (c.started && !c.complete) {
    const myMember = iAmMember ? c.members.find((m) => m.wallet.toLowerCase() === me) : null;
    const funded = c.contributionsThisRound === c.size;
    actions = `<div class="circle-actions">
      ${myMember && !myMember.contributed
        ? `<button class="btn primary" type="button" data-action="contribute" data-id="${c.id}">Contribute ${fmtUSDC(c.contribution)} tUSDC</button>`
        : myMember
          ? '<span class="action-hint">You\'re in for this round ✓</span>'
          : ""}
      ${funded
        ? `<button class="btn primary" type="button" data-action="payout" data-id="${c.id}" ${wallet ? "" : "disabled"}>Pay out pot in stock</button>`
        : `<span class="action-hint">Pot: ${fmtUSDC(c.contribution * BigInt(c.contributionsThisRound))} / ${fmtUSDC(pot)} tUSDC</span>`}
    </div>`;
  }

  return `<article class="circle-card">
    <div class="circle-head">
      <h3>Circle #${c.id}</h3>
      ${status}
    </div>
    <p class="circle-meta">${c.size} members · ${fmtUSDC(c.contribution)} tUSDC each per round · pot ${fmtUSDC(pot)} tUSDC · created by <span class="mono">${short(c.creator)}</span></p>
    <ol class="member-list">${memberRows}${emptySeats}</ol>
    ${actions}
  </article>`;
}

/* Stats are derived from contract state (exact at any age); the activity
   feed comes from the Blockscout explorer API because the public RPC
   limits eth_getLogs to a 200-block range. Logs are parsed locally with
   our own ABI. */
function loadStats(circles) {
  $("stat-circles").textContent = circles.length;
  $("stat-seats").textContent = circles.reduce((n, c) => n + c.members.length, 0);
  $("stat-contribs").textContent = circles.reduce(
    (n, c) => n + c.currentRound * c.size + c.contributionsThisRound, 0);
  $("stat-payouts").textContent = circles.reduce((n, c) => n + c.currentRound, 0);
}

async function loadActivity() {
  try {
    const res = await fetch(
      "https://base-sepolia.blockscout.com/api/v2/addresses/" + CONFIG.factory + "/logs");
    if (!res.ok) throw new Error("explorer " + res.status);
    const data = await res.json();
    const iface = new ethers.Interface(FACTORY_ABI);
    const lines = [];
    for (const item of data.items || []) {
      let parsed;
      try {
        parsed = iface.parseLog({ topics: item.topics.filter(Boolean), data: item.data });
      } catch { continue; }
      if (!parsed) continue;
      const a = parsed.args;
      let text = null;
      if (parsed.name === "CircleCreated")
        text = `Circle #${a.circleId} created — ${a.size} seats, ${fmtUSDC(a.contribution)} tUSDC/round`;
      else if (parsed.name === "MemberJoined")
        text = `${short(a.member)} joined circle #${a.circleId} · chose ${stockByAddress[a.stockToken.toLowerCase()]?.symbol || "stock"}`;
      else if (parsed.name === "Contributed")
        text = `${short(a.member)} contributed ${fmtUSDC(a.amount)} tUSDC · circle #${a.circleId} round ${Number(a.round) + 1}`;
      else if (parsed.name === "PaidOut")
        text = `💸 ${short(a.member)} paid ${fmtStock(a.stockAmount)} ${stockByAddress[a.stockToken.toLowerCase()]?.symbol || "stock"} · circle #${a.circleId} round ${Number(a.round) + 1}`;
      else if (parsed.name === "CircleStarted")
        text = `Circle #${a.circleId} filled — rotation locked, round 1 open`;
      else if (parsed.name === "CircleCompleted")
        text = `🎉 Circle #${a.circleId} complete — every member owns stock`;
      if (text) lines.push({ text, tx: item.transaction_hash });
      if (lines.length >= 15) break;
    }
    $("log").innerHTML = lines.length
      ? lines.map(({ text, tx }) =>
          `<li>${text} <a href="${CONFIG.explorer}/tx/${tx}" target="_blank" rel="noopener">tx ↗</a></li>`).join("")
      : "<li>No activity yet — be the first to take a seat.</li>";
  } catch (e) {
    console.error(e);
    $("log").innerHTML = '<li>Activity feed unavailable right now — <a href="' +
      CONFIG.explorer + "/address/" + CONFIG.factory +
      '" target="_blank" rel="noopener">see the contract on Basescan ↗</a></li>';
  }
}

async function loadPrices() {
  const rows = [];
  for (const s of CONFIG.stocks) {
    const price = await factoryRead.referencePrice(s.address);
    rows.push(`<tr>
      <td><span class="stock-dot" style="background:${s.color}"></span>${s.symbol} <small>${s.name}</small></td>
      <td class="mono">${fmtUSDC(price)} tUSDC</td>
      <td class="mono" data-stock-balance="${s.symbol}">—</td>
    </tr>`);
  }
  document.querySelector("#prices-table tbody").innerHTML = rows.join("");
}

async function refreshAll() {
  try {
    const circles = await loadCircles();
    const rank = (c) => (c.complete ? 2 : c.started ? 1 : 0);
    circles.sort((a, b) => rank(a) - rank(b) || b.id - a.id);
    $("circles").innerHTML = circles.length
      ? circles.map(circleCard).join("")
      : '<p class="loading">No circles yet — create the first one below.</p>';
    loadStats(circles);
    await Promise.all([loadActivity(), loadPrices()]);
    await refreshBalances();
  } catch (e) {
    console.error(e);
    $("circles").innerHTML = '<p class="loading">Could not read Base Sepolia just now — tap Refresh to retry.</p>';
  }
}

/* ------------------------------------------------------------ wiring */

$("connect-btn").addEventListener("click", connectWallet);
$("faucet-btn").addEventListener("click", faucet);
$("create-btn").addEventListener("click", createCircle);
$("refresh-btn").addEventListener("click", refreshAll);
$("circles").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-action]");
  if (!btn || btn.disabled) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === "join") joinCircle(id);
  if (btn.dataset.action === "payout") payout(id);
  if (btn.dataset.action === "contribute") {
    const c = circlesCache.find((x) => x.id === id);
    if (c) contribute(id, c.contribution);
  }
});

if (window.ethereum) {
  window.ethereum.on?.("accountsChanged", () => location.reload());
  window.ethereum.on?.("chainChanged", () => location.reload());
} else if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
  /* No injected wallet on mobile (e.g. X in-app browser): label the
     button for what it will actually do. */
  $("connect-btn").textContent = "Open in MetaMask";
  $("wallet-note").textContent = "Opens in the MetaMask app browser · Base Sepolia testnet";
}

refreshAll();
