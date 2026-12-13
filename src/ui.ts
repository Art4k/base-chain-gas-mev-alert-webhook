import {
  ORDERED_PRICING_TIERS,
  SUPPORTED_CHAINS,
  getOperatorJurisdiction,
  getOwnerPayoutAddress,
  getServiceName
} from "./config.js";
import type { Env } from "./types.js";

export function renderDashboardHtml(env: Env): string {
  const serviceName = getServiceName(env);
  const payoutAddress = getOwnerPayoutAddress(env);
  const jurisdiction = getOperatorJurisdiction(env);
  const baseUsdc = SUPPORTED_CHAINS.base.usdcAddress;

  const tierCards = ORDERED_PRICING_TIERS.map(
    (tier) => `
      <div class="card tier-card">
        <div class="tier-head">
          <span class="tier-name">${tier.name}</span>
          <span class="tier-price">${tier.priceUsdc} USDC</span>
        </div>
        <p class="muted">${tier.description}</p>
        <ul class="feat-list">
          ${tier.features.map((f) => `<li>✓ ${f}</li>`).join("")}
        </ul>
        <div class="tier-actions">
          <button class="btn btn-secondary" onclick="selectTier('${tier.id}', ${tier.priceUsdc})">Select ${tier.priceUsdc} USDC</button>
        </div>
      </div>`
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${serviceName}</title>
  <style>
    :root {
      --bg: #070b16;
      --panel: #10172a;
      --panel-2: #0c1222;
      --border: #23304f;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #3b82f6;
      --accent-2: #22d3ee;
      --ok: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, #11224d 0%, var(--bg) 45%);
      color: var(--text);
      line-height: 1.55;
    }
    header {
      border-bottom: 1px solid var(--border);
      background: rgba(7, 11, 22, 0.85);
      backdrop-filter: blur(8px);
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 0 1.25rem; }
    .nav { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.9rem 0; flex-wrap: wrap; }
    .brand { display: flex; align-items: center; gap: 0.65rem; font-weight: 700; letter-spacing: -0.01em; }
    .dot { width: 10px; height: 10px; border-radius: 999px; background: var(--ok); box-shadow: 0 0 10px var(--ok); }
    .nav-links { display: flex; gap: 1rem; font-size: 0.9rem; flex-wrap: wrap; }
    .nav-links a { color: var(--muted); text-decoration: none; }
    .nav-links a:hover { color: #fff; }
    .hero { padding: 2.5rem 0 1.5rem; }
    .pill { display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.78rem; padding: 0.25rem 0.7rem; border-radius: 999px; border: 1px solid #2b4170; background: #0f1c3a; color: #93c5fd; }
    h1 { font-size: clamp(1.8rem, 3.6vw, 2.75rem); margin: 0.85rem 0 0.6rem; line-height: 1.15; letter-spacing: -0.02em; }
    h2 { font-size: 1.35rem; margin: 0 0 0.75rem; }
    h3 { font-size: 1.05rem; margin: 0 0 0.5rem; }
    .muted { color: var(--muted); }
    .grid { display: grid; gap: 1rem; }
    .grid-4 { grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
    .grid-3 { grid-template-columns: repeat(auto-fit, minmax(275px, 1fr)); }
    .grid-2 { grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); }
    .card { background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 1.25rem; }
    .metric-label { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
    .metric-val { font-size: 1.65rem; font-weight: 700; margin: 0.25rem 0; }
    .metric-sub { font-size: 0.82rem; color: var(--muted); }
    .badge { display: inline-block; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
    .sev-normal { background: rgba(34,197,94,.16); color: #86efac; border: 1px solid rgba(34,197,94,.35); }
    .sev-elevated { background: rgba(245,158,11,.16); color: #fde68a; border: 1px solid rgba(245,158,11,.35); }
    .sev-high { background: rgba(249,115,22,.16); color: #fdba74; border: 1px solid rgba(249,115,22,.35); }
    .sev-critical { background: rgba(239,68,68,.18); color: #fca5a5; border: 1px solid rgba(239,68,68,.4); }
    section { padding: 1.25rem 0; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem;
      background: linear-gradient(135deg, var(--accent), #2563eb);
      color: #fff; border: none; border-radius: 9px; padding: 0.6rem 1rem;
      font-weight: 600; font-size: 0.9rem; cursor: pointer; text-decoration: none;
    }
    .btn:hover { filter: brightness(1.08); }
    .btn-secondary { background: #17233f; border: 1px solid #2b3f6b; color: #dbeafe; }
    .btn-danger { background: rgba(239,68,68,.15); border: 1px solid rgba(239,68,68,.4); color: #fca5a5; }
    input, select {
      width: 100%; background: var(--panel-2); color: var(--text);
      border: 1px solid var(--border); border-radius: 9px; padding: 0.6rem 0.75rem;
      font-size: 0.9rem; margin-top: 0.3rem;
    }
    label { display: block; font-size: 0.82rem; color: var(--muted); margin-bottom: 0.75rem; }
    .code-box {
      background: #060912; border: 1px solid var(--border); border-radius: 10px;
      padding: 0.85rem; overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.82rem; color: #bae6fd; white-space: pre-wrap; word-break: break-all;
    }
    .addr-bar { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; background: #060912; border: 1px solid var(--border); border-radius: 10px; padding: 0.75rem; }
    .addr-bar code { font-family: ui-monospace, monospace; color: #7dd3fc; font-size: 0.88rem; word-break: break-all; }
    .tier-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; margin-bottom: 0.4rem; }
    .tier-name { font-weight: 700; font-size: 1.05rem; }
    .tier-price { font-weight: 800; color: var(--accent-2); font-size: 1.15rem; }
    .feat-list { list-style: none; padding: 0; margin: 0.75rem 0 1rem; font-size: 0.86rem; color: #cbd5e1; }
    .feat-list li { margin-bottom: 0.35rem; }
    .status-msg { margin-top: 0.75rem; font-size: 0.86rem; padding: 0.65rem 0.85rem; border-radius: 9px; display: none; }
    .status-ok { display: block; background: rgba(34,197,94,.12); border: 1px solid rgba(34,197,94,.35); color: #bbf7d0; }
    .status-err { display: block; background: rgba(239,68,68,.12); border: 1px solid rgba(239,68,68,.35); color: #fecaca; }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    th, td { text-align: left; padding: 0.55rem 0.5rem; border-bottom: 1px solid #1e293b; }
    th { color: var(--muted); font-weight: 600; }
    footer { border-top: 1px solid var(--border); margin-top: 2rem; padding: 1.5rem 0 2.5rem; font-size: 0.84rem; color: var(--muted); }
  </style>
</head>
<body>
  <header>
    <div class="wrap nav">
      <div class="brand"><span class="dot"></span> <span>BasePulse</span> <span class="muted" style="font-weight:400;">Base L2 Gas &amp; MEV Webhook</span></div>
      <div class="nav-links">
        <a href="#telemetry">Live Telemetry</a>
        <a href="#pricing">USDC Access</a>
        <a href="#webhooks">Manage Webhooks</a>
        <a href="#docs">API Docs</a>
        <a href="/openapi.json">OpenAPI</a>
        <a href="/legal">EU/GDPR Legal</a>
      </div>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <span class="pill">⚡ Cloudflare Workers • Base Mainnet (Chain 8453) • Non-Custodial USDC • EU/LT Compliant</span>
      <h1>Real-Time Base L2 Gas Spike &amp; MEV Anomaly Alerts for Discord, Telegram &amp; Bots</h1>
      <p class="muted" style="max-width:740px;">
        Serverless Base Mainnet block telemetry detecting L2 base-fee surges, top-of-block Priority Gas Auctions (PGA), and DEX router MEV clusters.
        Activate instant API tokens directly on-chain with USDC — zero custody, zero Stripe friction, zero trackers.
      </p>
      <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-top:1rem;">
        <button class="btn" onclick="refreshSnapshot()">↻ Refresh Live Base Block</button>
        <a class="btn btn-secondary" href="#pricing">Mint API Token (USDC)</a>
        <a class="btn btn-secondary" href="/api/v1/snapshot" target="_blank">View Raw JSON Snapshot ↗</a>
      </div>
    </section>

    <section id="telemetry">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.75rem;">
        <h2 style="margin:0;">Live Base Mainnet Telemetry</h2>
        <span id="block-meta" class="muted" style="font-size:0.86rem;">Loading latest Base block…</span>
      </div>

      <div class="grid grid-4">
        <div class="card">
          <div class="metric-label">L2 Base Fee</div>
          <div class="metric-val" id="m-basefee">—</div>
          <div class="metric-sub" id="m-spike">vs 10-block rolling baseline</div>
        </div>
        <div class="card">
          <div class="metric-label">Priority Tip (Med / Max)</div>
          <div class="metric-val" id="m-tip">—</div>
          <div class="metric-sub" id="m-p90">p90 tip —</div>
        </div>
        <div class="card">
          <div class="metric-label">MEV Anomaly Score</div>
          <div class="metric-val" id="m-mev">—</div>
          <div class="metric-sub" id="m-sev"><span class="badge sev-normal">WAITING</span></div>
        </div>
        <div class="card">
          <div class="metric-label">Block Gas Utilization</div>
          <div class="metric-val" id="m-util">—</div>
          <div class="metric-sub" id="m-txs">— transactions</div>
        </div>
      </div>

      <div class="grid grid-2" style="margin-top:1rem;">
        <div class="card">
          <h3>Detected Signals</h3>
          <ul id="signals-list" class="feat-list"><li>Fetching live Base mainnet block…</li></ul>
        </div>
        <div class="card">
          <h3>Top Priority-Fee Outliers (PGA / MEV)</h3>
          <div style="overflow-x:auto;">
            <table>
              <thead><tr><th>Tx</th><th>Tip (Gwei)</th><th>Ratio</th><th>Target</th></tr></thead>
              <tbody id="outliers-body"><tr><td colspan="4" class="muted">No outliers yet</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
    </section>

    <section id="pricing">
      <h2>Non-Custodial USDC Subscriptions &amp; Token Minting</h2>
      <p class="muted">Send USDC directly from your wallet on Base (recommended, &lt;$0.001 fee), Polygon, or Ethereum to the receive-only payout address below, then paste your transaction hash to mint your signed API access token immediately.</p>
      <div class="grid grid-3" style="margin-bottom:1rem;">${tierCards}</div>

      <div class="grid grid-2">
        <div class="card">
          <h3>Step 1 — Send USDC to Receive-Only Payout Address</h3>
          <p class="muted" style="font-size:0.85rem;">Never share private keys or seed phrases. Transfer USDC directly on-chain:</p>
          <div class="addr-bar">
            <code id="payout-addr">${payoutAddress}</code>
            <button class="btn btn-secondary" style="padding:0.35rem 0.7rem; font-size:0.8rem;" onclick="copyPayout()">Copy</button>
            <a class="btn btn-secondary" style="padding:0.35rem 0.7rem; font-size:0.8rem;" href="https://basescan.org/address/${payoutAddress}" target="_blank">BaseScan ↗</a>
          </div>
          <p class="muted" style="font-size:0.8rem; margin-top:0.75rem;">
            Base USDC Contract: <code>${baseUsdc}</code><br/>
            Selected Tier: <strong id="selected-tier-label">Pro 30-Day Pass (9 USDC)</strong>
          </p>
        </div>

        <div class="card">
          <h3>Step 2 — Verify On-Chain &amp; Mint Access Token</h3>
          <label>
            Settlement Chain
            <select id="pay-chain">
              <option value="base">Base Mainnet (Chain 8453 — Recommended)</option>
              <option value="polygon">Polygon PoS (Chain 137)</option>
              <option value="ethereum">Ethereum Mainnet (Chain 1)</option>
            </select>
          </label>
          <label>
            USDC Transfer Transaction Hash (0x…)
            <input id="pay-txhash" placeholder="0x..." autocomplete="off" />
          </label>
          <button class="btn" onclick="verifyPayment()">Verify eth_getTransactionReceipt &amp; Mint Token</button>
          <div id="pay-status" class="status-msg"></div>
          <div id="token-output-wrap" style="display:none; margin-top:0.75rem;">
            <div class="metric-label">Your Signed API Access Token</div>
            <div class="code-box" id="minted-token"></div>
          </div>
        </div>
      </div>
    </section>

    <section id="webhooks">
      <h2>Self-Serve Discord / Telegram / Bot Webhook Manager</h2>
      <div class="grid grid-2">
        <div class="card">
          <h3>Register Alert Webhook</h3>
          <label>
            Bearer Access Token (bp_live_…)
            <input id="wh-token" placeholder="Paste minted API token" autocomplete="off" />
          </label>
          <label>
            Label
            <input id="wh-label" placeholder="Base Alpha Discord #gas-alerts" />
          </label>
          <div class="grid grid-2" style="gap:0.6rem;">
            <label>
              Channel
              <select id="wh-channel" onchange="toggleTelegramField()">
                <option value="discord">Discord Webhook</option>
                <option value="telegram">Telegram Bot API</option>
                <option value="custom">Custom HMAC JSON Webhook</option>
              </select>
            </label>
            <label>
              Cooldown (seconds)
              <input id="wh-cooldown" type="number" value="300" min="30" max="86400" />
            </label>
          </div>
          <label>
            HTTPS Webhook URL
            <input id="wh-url" placeholder="https://discord.com/api/webhooks/..." />
          </label>
          <label id="tg-chat-wrap" style="display:none;">
            Telegram Chat ID (required for api.telegram.org)
            <input id="wh-chatid" placeholder="-1001234567890" />
          </label>
          <div class="grid grid-3" style="gap:0.6rem;">
            <label>Base Fee ≥ Gwei <input id="wh-gas" type="number" step="0.01" value="0.25" /></label>
            <label>Max Tip ≥ Gwei <input id="wh-tip" type="number" step="0.01" value="0.20" /></label>
            <label>MEV Score ≥ <input id="wh-mev" type="number" min="10" max="100" value="60" /></label>
          </div>
          <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
            <button class="btn" onclick="createWebhook()">Save Webhook</button>
            <button class="btn btn-secondary" onclick="loadWebhooks()">List My Webhooks</button>
          </div>
          <div id="wh-status" class="status-msg"></div>
        </div>

        <div class="card">
          <h3>Active Subscriptions</h3>
          <p class="muted" style="font-size:0.84rem;">Test live Discord/Telegram delivery or delete immediately (GDPR Art. 17 right to erasure).</p>
          <div id="wh-list" class="muted" style="font-size:0.88rem;">Paste your API token and click "List My Webhooks".</div>
        </div>
      </div>
    </section>

    <section id="docs">
      <h2>Quickstart API Reference</h2>
      <div class="card">
        <div class="code-box" id="curl-examples"># 1. Fetch live Base L2 gas &amp; MEV snapshot (free, no auth)
curl -s "${"${ORIGIN}"}/api/v1/snapshot" | jq .

# 2. Verify on-chain Base USDC payment &amp; mint API token
curl -s -X POST "${"${ORIGIN}"}/api/v1/payments/verify" \\
  -H "content-type: application/json" \\
  -d '{"txHash":"0xYOUR_BASE_USDC_TX_HASH","chain":"base"}'

# 3. Register a Discord alert webhook
curl -s -X POST "${"${ORIGIN}"}/api/v1/webhooks" \\
  -H "authorization: Bearer bp_live_YOUR_TOKEN" \\
  -H "content-type: application/json" \\
  -d '{"label":"Base Gas Alerts","channel":"discord","url":"https://discord.com/api/webhooks/ID/TOKEN","gasSpikeThresholdGwei":0.25,"mevScoreThreshold":60}'</div>
      </div>
    </section>
  </main>

  <footer>
    <div class="wrap" style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.75rem;">
      <div>${serviceName} • Jurisdiction: ${jurisdiction} • Zero cookies / GDPR compliant</div>
      <div><a href="/legal" style="color:#93c5fd;">Legal &amp; Privacy</a> • <a href="/openapi.json" style="color:#93c5fd;">OpenAPI 3.1</a> • <a href="/api/v1/health" style="color:#93c5fd;">Health</a></div>
    </div>
  </footer>

  <script>
    const originUrl = window.location.origin;
    const curlBox = document.getElementById("curl-examples");
    if (curlBox) {
      curlBox.textContent = curlBox.textContent.replaceAll("${"${ORIGIN}"}", originUrl);
    }

    function selectTier(id, price) {
      const names = { pro_30d: "Pro 30-Day Pass", team_90d: "Alpha Community 90-Day Pass", lifetime: "One-Time Access Token Mint" };
      document.getElementById("selected-tier-label").textContent = (names[id] || id) + " (" + price + " USDC)";
      document.getElementById("pay-txhash").focus();
    }

    async function copyPayout() {
      const addr = document.getElementById("payout-addr").textContent.trim();
      await navigator.clipboard.writeText(addr);
      alert("Copied payout address: " + addr);
    }

    function toggleTelegramField() {
      const ch = document.getElementById("wh-channel").value;
      document.getElementById("tg-chat-wrap").style.display = ch === "telegram" ? "block" : "none";
      const urlEl = document.getElementById("wh-url");
      if (ch === "discord") urlEl.placeholder = "https://discord.com/api/webhooks/...";
      else if (ch === "telegram") urlEl.placeholder = "https://api.telegram.org/bot<TOKEN>/sendMessage";
      else urlEl.placeholder = "https://your-bot.example.com/webhooks/basepulse";
    }

    function showStatus(id, ok, msg) {
      const el = document.getElementById(id);
      el.className = "status-msg " + (ok ? "status-ok" : "status-err");
      el.textContent = msg;
    }

    async function refreshSnapshot() {
      const meta = document.getElementById("block-meta");
      meta.textContent = "Querying Base Mainnet RPC…";
      try {
        const res = await fetch("/api/v1/snapshot");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to fetch snapshot");

        meta.textContent = "Block #" + data.blockNumber + " • " + new Date(data.blockTimestamp).toLocaleTimeString() + " • " + data.rpcEndpoint;
        document.getElementById("m-basefee").textContent = data.gas.baseFeeGwei + " Gwei";
        document.getElementById("m-spike").textContent = data.gas.baseFeeSpikeRatio + "x vs baseline (" + data.gas.baselineBaseFeeGwei + " Gwei)";
        document.getElementById("m-tip").textContent = data.gas.medianPriorityFeeGwei + " / " + data.gas.maxPriorityFeeGwei;
        document.getElementById("m-p90").textContent = "p90 priority tip: " + data.gas.p90PriorityFeeGwei + " Gwei";
        document.getElementById("m-mev").textContent = data.mev.score + " / 100";
        document.getElementById("m-sev").innerHTML = '<span class="badge sev-' + data.mev.severity + '">' + data.mev.severity + '</span>';
        document.getElementById("m-util").textContent = data.gas.gasUtilizationPct + "%";
        document.getElementById("m-txs").textContent = data.txCount + " txs in block";

        const sigList = document.getElementById("signals-list");
        sigList.innerHTML = data.mev.signals.map((s) => "<li>▸ " + s + "</li>").join("");

        const tbody = document.getElementById("outliers-body");
        if (data.mev.outliers && data.mev.outliers.length) {
          tbody.innerHTML = data.mev.outliers.map((o) =>
            '<tr><td><a style="color:#60a5fa;" target="_blank" href="https://basescan.org/tx/' + o.hash + '">' + o.hash.slice(0, 12) + '…</a></td>' +
            '<td>' + o.priorityFeeGwei + '</td><td>' + o.ratioToMedian + 'x</td><td>' + (o.protocolLabel || (o.to ? o.to.slice(0, 10) + '…' : 'Create')) + '</td></tr>'
          ).join("");
        } else {
          tbody.innerHTML = '<tr><td colspan="4" class="muted">No high-tip PGA outliers in latest block.</td></tr>';
        }
      } catch (err) {
        meta.textContent = "RPC error: " + (err.message || err);
      }
    }

    async function verifyPayment() {
      const txHash = document.getElementById("pay-txhash").value.trim();
      const chain = document.getElementById("pay-chain").value;
      if (!txHash) return showStatus("pay-status", false, "Enter a 0x transaction hash.");
      showStatus("pay-status", true, "Verifying USDC Transfer log on " + chain + "…");
      try {
        const res = await fetch("/api/v1/payments/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ txHash, chain })
        });
        const data = await res.json();
        if (!res.ok) return showStatus("pay-status", false, data.error || "Verification failed");
        showStatus("pay-status", true, "Verified " + data.payment.amountUsdc + " USDC (" + data.payment.tier + "). Receipt: " + data.payment.receiptId);
        document.getElementById("minted-token").textContent = data.accessToken;
        document.getElementById("token-output-wrap").style.display = "block";
        document.getElementById("wh-token").value = data.accessToken;
      } catch (err) {
        showStatus("pay-status", false, "Network error: " + (err.message || err));
      }
    }

    async function createWebhook() {
      const token = document.getElementById("wh-token").value.trim();
      if (!token) return showStatus("wh-status", false, "Provide your Bearer access token first.");
      const body = {
        label: document.getElementById("wh-label").value.trim() || "Base Alert",
        channel: document.getElementById("wh-channel").value,
        url: document.getElementById("wh-url").value.trim(),
        telegramChatId: document.getElementById("wh-chatid").value.trim() || undefined,
        gasSpikeThresholdGwei: Number(document.getElementById("wh-gas").value),
        priorityFeeThresholdGwei: Number(document.getElementById("wh-tip").value),
        mevScoreThreshold: Number(document.getElementById("wh-mev").value),
        minCooldownSeconds: Number(document.getElementById("wh-cooldown").value)
      };
      try {
        const res = await fetch("/api/v1/webhooks", {
          method: "POST",
          headers: { "content-type": "application/json", "authorization": "Bearer " + token },
          body: JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok) return showStatus("wh-status", false, data.error || "Could not create webhook");
        showStatus("wh-status", true, "Registered webhook " + data.subscription.id);
        loadWebhooks();
      } catch (err) {
        showStatus("wh-status", false, "Error: " + (err.message || err));
      }
    }

    async function loadWebhooks() {
      const token = document.getElementById("wh-token").value.trim();
      const box = document.getElementById("wh-list");
      if (!token) { box.textContent = "Paste your API token first."; return; }
      const res = await fetch("/api/v1/webhooks", { headers: { "authorization": "Bearer " + token } });
      const data = await res.json();
      if (!res.ok) { box.textContent = data.error || "Unauthorized"; return; }
      if (!data.subscriptions.length) { box.textContent = "No webhooks registered yet."; return; }
      box.innerHTML = data.subscriptions.map((s) =>
        '<div style="border:1px solid #23304f; border-radius:10px; padding:0.75rem; margin-bottom:0.65rem;">' +
        '<div><strong>' + s.label + '</strong> <span class="badge sev-normal">' + s.channel + '</span></div>' +
        '<div class="muted" style="font-size:0.8rem; margin:0.25rem 0;">Gas ≥ ' + s.gasSpikeThresholdGwei + ' Gwei • Tip ≥ ' + s.priorityFeeThresholdGwei + ' Gwei • MEV ≥ ' + s.mevScoreThreshold + '</div>' +
        '<div style="display:flex; gap:0.5rem; margin-top:0.4rem;">' +
        '<button class="btn btn-secondary" style="padding:0.3rem 0.65rem; font-size:0.78rem;" onclick="testWebhook(\\'' + s.id + '\\')">Send Test</button>' +
        '<button class="btn btn-danger" style="padding:0.3rem 0.65rem; font-size:0.78rem;" onclick="deleteWebhook(\\'' + s.id + '\\')">Delete (GDPR)</button>' +
        '</div></div>'
      ).join("");
    }

    async function testWebhook(id) {
      const token = document.getElementById("wh-token").value.trim();
      const res = await fetch("/api/v1/webhooks/" + id + "/test", {
        method: "POST",
        headers: { "authorization": "Bearer " + token }
      });
      const data = await res.json();
      alert(res.ok ? ("Test delivery: " + JSON.stringify(data.delivery)) : (data.error || "Failed"));
    }

    async function deleteWebhook(id) {
      const token = document.getElementById("wh-token").value.trim();
      const res = await fetch("/api/v1/webhooks/" + id, {
        method: "DELETE",
        headers: { "authorization": "Bearer " + token }
      });
      if (res.ok) loadWebhooks();
    }

    refreshSnapshot();
  </script>
</body>
</html>`;
}
