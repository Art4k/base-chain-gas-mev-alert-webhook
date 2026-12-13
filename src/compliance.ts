import {
  SUPPORTED_CHAINS,
  getOperatorJurisdiction,
  getOwnerPayoutAddress,
  getServiceName
} from "./config.js";
import type { Env, PaymentRecord } from "./types.js";

export function buildComplianceMetadata(env: Env) {
  return {
    serviceName: getServiceName(env),
    jurisdiction: getOperatorJurisdiction(env),
    gdpr: {
      dataControllerRegion: "Lithuania / European Union (Regulation (EU) 2016/679)",
      dataMinimization: true,
      cookiesUsed: false,
      trackingScripts: false,
      personalDataCollected: [
        "User-provided Discord/Telegram/Custom webhook URL (deleted immediately upon DELETE /api/v1/webhooks/:id)",
        "Public blockchain payer address and transaction hash (already public on-chain ledger data)"
      ],
      rightToErasureEndpoint: "DELETE /api/v1/webhooks/:id"
    },
    micaAndNonCustodialNotice: {
      custodyOfFunds: false,
      acceptsPrivateKeysOrSeedPhrases: false,
      paymentModel: "Direct peer-to-peer non-custodial ERC-20 USDC transfer to operator receive-only address",
      receiveOnlyAddress: getOwnerPayoutAddress(env),
      financialAdviceDisclaimer:
        "All Base L2 gas metrics and MEV anomaly scores are automated informational telemetry only and do not constitute investment, trading, or financial advice."
    },
    supportedPaymentChains: Object.values(SUPPORTED_CHAINS).map((c) => ({
      chain: c.id,
      name: c.name,
      chainId: c.chainId,
      usdcContract: c.usdcAddress
    }))
  };
}

export function buildPaymentReceiptDocument(record: PaymentRecord, env: Env) {
  const chainConfig = SUPPORTED_CHAINS[record.chain];
  return {
    receiptId: record.receiptId,
    issuedAt: record.verifiedAt,
    service: getServiceName(env),
    jurisdiction: getOperatorJurisdiction(env),
    supplyType: "Automated Digital Software Access (Non-Custodial Crypto Settlement)",
    settlement: {
      asset: "USDC",
      network: chainConfig.name,
      chainId: chainConfig.chainId,
      tokenContract: record.tokenContract,
      txHash: record.txHash,
      explorerUrl: `${chainConfig.explorerBaseUrl}/tx/${record.txHash}`,
      payerAddress: record.payerAddress,
      recipientAddress: record.recipientAddress,
      amountUsdc: record.amountUsdc,
      blockNumber: record.blockNumber,
      confirmations: record.confirmations
    },
    entitlement: {
      tier: record.tier,
      validFrom: record.verifiedAt,
      validUntil: record.expiresAt
    },
    taxAndAccountingNote:
      "Retain this JSON receipt alongside the on-chain transaction hash for EU/Lithuanian accounting and VAT record-keeping."
  };
}

export function renderLegalHtml(env: Env): string {
  const serviceName = getServiceName(env);
  const jurisdiction = getOperatorJurisdiction(env);
  const payout = getOwnerPayoutAddress(env);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Legal, GDPR & EU Compliance — ${serviceName}</title>
  <style>
    body { font-family: Inter, system-ui, sans-serif; background: #0b1020; color: #e2e8f0; margin: 0; padding: 2rem 1rem; line-height: 1.65; }
    main { max-width: 820px; margin: 0 auto; background: #11182d; border: 1px solid #243055; border-radius: 14px; padding: 2rem; }
    h1, h2 { color: #f8fafc; }
    a { color: #60a5fa; }
    code { background: #0f172a; padding: 0.15rem 0.4rem; border-radius: 5px; font-size: 0.9em; color: #93c5fd; }
    .badge { display: inline-block; background: #1e293b; border: 1px solid #334155; padding: 0.2rem 0.6rem; border-radius: 999px; font-size: 0.8rem; color: #38bdf8; }
  </style>
</head>
<body>
  <main>
    <p><a href="/">← Back to Dashboard</a></p>
    <span class="badge">EU / Lithuania Compliance • GDPR • Non-Custodial</span>
    <h1>Legal, Privacy &amp; Compliance Notice</h1>
    <p><strong>Service:</strong> ${serviceName}<br/>
    <strong>Jurisdiction:</strong> ${jurisdiction}<br/>
    <strong>Receive-Only Public Payout Address:</strong> <code>${payout}</code></p>

    <h2>1. GDPR Privacy Notice (Regulation (EU) 2016/679)</h2>
    <ul>
      <li><strong>Zero Cookies &amp; Zero Tracking:</strong> This service sets no tracking cookies, analytics pixels, or third-party ad scripts.</li>
      <li><strong>Data Minimization:</strong> We store only the webhook destination URL, alert thresholds, and public on-chain USDC payment metadata required to deliver alerts.</li>
      <li><strong>Right to Erasure (Art. 17):</strong> You may delete any registered webhook instantly at any time via <code>DELETE /api/v1/webhooks/:id</code> or via the dashboard UI.</li>
      <li><strong>Purpose Limitation:</strong> Webhook URLs are used strictly to dispatch Base L2 gas and MEV telemetry alerts you configured.</li>
    </ul>

    <h2>2. Non-Custodial Crypto Settlement &amp; MiCA Scope</h2>
    <ul>
      <li>Payments are direct peer-to-peer ERC-20 USDC transfers sent from your own wallet to the operator's receive-only public address (<code>${payout}</code>).</li>
      <li>This software <strong>never</strong> custodies user funds, never requests private keys or seed phrases, and never executes trades or smart contract custody on your behalf.</li>
      <li>Payment verification is read-only via public JSON-RPC <code>eth_getTransactionReceipt</code>.</li>
      <li>Digital software access is delivered immediately upon on-chain confirmation; verifiable JSON receipts are available via <code>GET /api/v1/payments/receipt/:txHash</code> for EU/Lithuanian accounting.</li>
    </ul>

    <h2>3. Informational Telemetry Disclaimer</h2>
    <p>Base L2 gas metrics, Priority Gas Auction (PGA) outlier detection, and MEV anomaly scores are provided strictly on an "as-is" informational basis. Nothing delivered by this API or its webhooks constitutes financial, investment, trading, legal, or tax advice.</p>
  </main>
</body>
</html>`;
}
