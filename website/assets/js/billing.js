/* DBLens Billing & Subscription Client (Stripe · Paddle · Alipay · WeChat Pay + Ed25519 Portal) */
(() => {
  const FALLBACK_PLANS = [
    { code: "pro_annual", name: "DBLens Pro (Annual)", tier: "PRO", billing_cycle: "annual", price_usd_cents: 3900, price_cny_cents: 26900, price_jpy: 5800, price_eur_cents: 3600, default_seats: 1 },
    { code: "pro_perpetual", name: "DBLens Pro (Perpetual)", tier: "PRO", billing_cycle: "perpetual", price_usd_cents: 7900, price_cny_cents: 59900, price_jpy: 11800, price_eur_cents: 7400, default_seats: 1 },
    { code: "team_annual", name: "DBLens Team (Annual)", tier: "TEAM", billing_cycle: "annual", price_usd_cents: 9900, price_cny_cents: 69900, price_jpy: 14800, price_eur_cents: 9200, default_seats: 5 },
    { code: "team_perpetual", name: "DBLens Team (Perpetual)", tier: "TEAM", billing_cycle: "perpetual", price_usd_cents: 19900, price_cny_cents: 168000, price_jpy: 29800, price_eur_cents: 18500, default_seats: 5 },
  ];

  const PROVIDER_LABELS = {
    stripe: "Stripe (Global Cards / Apple Pay / Google Pay)",
    paddle: "Paddle (Global MoR · Automated VAT/Tax)",
    alipay: "Alipay / 支付宝 (Domestic QR Scan)",
    wechat: "WeChat Pay / 微信支付 (Native v3 QR)",
  };

  function formatMoney(currency, minor) {
    const cur = (currency || "USD").toUpperCase();
    if (cur === "JPY") return `¥${Number(minor).toLocaleString("en-US")}`;
    const major = (Number(minor) / 100).toFixed(2);
    if (cur === "CNY") return `¥${major} CNY`;
    if (cur === "EUR") return `€${major} EUR`;
    return `$${major} USD`;
  }

  function amountMinorForPlan(plan, currency, seats) {
    const s = Math.max(1, Number(seats) || 1);
    const cur = (currency || "USD").toUpperCase();
    if (cur === "CNY") return plan.price_cny_cents * s;
    if (cur === "JPY") return plan.price_jpy * s;
    if (cur === "EUR") return plan.price_eur_cents * s;
    return plan.price_usd_cents * s;
  }

  function escHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const API_BASE =
    window.location.hostname.endsWith("github.io")
      ? "https://dblens-billing.chenboxin1992.workers.dev"
      : "";

  async function apiJson(url, opts = {}) {
    const fullUrl = url.startsWith("/") ? `${API_BASE}${url}` : url;
    const resp = await fetch(fullUrl, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  function bindCopyButtons(scope = document) {
    scope.querySelectorAll("[data-copy-text]").forEach((btn) => {
      if (btn.dataset.copyBound) return;
      btn.dataset.copyBound = "1";
      btn.addEventListener("click", () => {
        const text = btn.getAttribute("data-copy-text") || "";
        if (navigator.clipboard && text) {
          navigator.clipboard.writeText(text).catch(() => {});
        }
        const orig = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = orig; }, 1600);
      });
    });
  }

  /* ==================== CHECKOUT PAGE CONTROLLER ==================== */
  async function initCheckoutPage() {
    const root = document.getElementById("dblens-checkout-app");
    if (!root) return;

    const params = new URLSearchParams(window.location.search);
    const state = {
      plans: FALLBACK_PLANS,
      planCode: params.get("plan") || "pro_perpetual",
      provider: (params.get("provider") || "stripe").toLowerCase(),
      currency: params.get("currency") || "",
      seats: 1,
      activeOrder: null,
      activeGateway: null,
      activeSub: null,
      pollTimer: null,
      sandboxEnabled: true,
    };

    if (!["stripe", "paddle", "alipay", "wechat"].includes(state.provider)) {
      state.provider = "stripe";
    }
    if (!state.currency) {
      state.currency = (state.provider === "alipay" || state.provider === "wechat") ? "CNY" : "USD";
    }

    const statusBadge = document.getElementById("billing-server-status");
    const planGrid = document.getElementById("plan-picker-grid");
    const seatInput = document.getElementById("checkout-seats");
    const currencySelect = document.getElementById("checkout-currency");
    const emailInput = document.getElementById("checkout-email");
    const nameInput = document.getElementById("checkout-name");
    const emailErr = document.getElementById("checkout-email-error");
    const submitBtn = document.getElementById("btn-create-order");
    const sumPlan = document.getElementById("sum-plan");
    const sumCycle = document.getElementById("sum-cycle");
    const sumSeats = document.getElementById("sum-seats");
    const sumGateway = document.getElementById("sum-gateway");
    const sumTotal = document.getElementById("sum-total");
    const settlementMount = document.getElementById("payment-settlement-mount");

    const savedEmail = params.get("email") || localStorage.getItem("dblens-billing-email") || "";
    if (savedEmail && emailInput) emailInput.value = savedEmail;

    // Fetch live plans & gateway modes from real dblens-billing-server
    try {
      const data = await apiJson("/api/plans");
      if (Array.isArray(data.plans) && data.plans.length > 0) {
        state.plans = data.plans;
      }
      if (statusBadge) {
        const modes = data.providers || {};
        statusBadge.textContent = `Live SQLite Billing Engine · Stripe:${modes.stripe || "sandbox"} · Alipay:${modes.alipay || "sandbox"} · WeChat:${modes.wechat || "sandbox"}`;
        statusBadge.className = "status-badge status-active";
      }
    } catch (err) {
      if (statusBadge) {
        statusBadge.textContent = `Billing API offline (${err.message}) — start dblens-billing-server`;
        statusBadge.className = "status-badge status-cancelled";
      }
    }

    const currentPlan = () => state.plans.find((p) => p.code === state.planCode) || state.plans[0];
    state.seats = currentPlan().default_seats || 1;
    if (seatInput) seatInput.value = String(state.seats);
    if (currencySelect) currencySelect.value = state.currency;

    function renderPlans() {
      if (!planGrid) return;
      planGrid.innerHTML = state.plans.map((p) => {
        const sel = p.code === state.planCode;
        const unitMinor = amountMinorForPlan(p, state.currency, 1);
        const cycleLabel = p.billing_cycle === "perpetual"
          ? "One-time perpetual · Offline Ed25519"
          : "Billed annually · Continuous updates";
        const badge = p.code === "pro_perpetual"
          ? `<span class="edition-team">Popular</span>`
          : `<span class="brand-ver">${escHtml(p.tier)}</span>`;
        return `
          <button type="button" class="plan-option ${sel ? "selected" : ""}" data-plan-code="${escHtml(p.code)}" aria-pressed="${sel}">
            <div class="plan-opt-top">
              <span class="plan-opt-name">${escHtml(p.name)}</span>
              ${badge}
            </div>
            <div class="plan-opt-price">${escHtml(formatMoney(state.currency, unitMinor))}</div>
            <div class="plan-opt-meta">${escHtml(cycleLabel)} · Default ${p.default_seats} seat(s)</div>
          </button>`;
      }).join("");

      planGrid.querySelectorAll("[data-plan-code]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.planCode = btn.getAttribute("data-plan-code") || "pro_perpetual";
          const pl = currentPlan();
          state.seats = pl.default_seats || 1;
          if (seatInput) seatInput.value = String(state.seats);
          renderPlans();
          renderSummary();
        });
      });
    }

    function syncGatewayCards() {
      document.querySelectorAll("[data-gateway]").forEach((card) => {
        const gw = card.getAttribute("data-gateway");
        const active = gw === state.provider;
        card.classList.toggle("selected", active);
        card.setAttribute("aria-pressed", String(active));
      });
    }

    function renderSummary() {
      const pl = currentPlan();
      const minor = amountMinorForPlan(pl, state.currency, state.seats);
      if (sumPlan) sumPlan.textContent = pl.name;
      if (sumCycle) sumCycle.textContent = pl.billing_cycle === "perpetual" ? "Perpetual (Buy Once)" : "Annual Subscription";
      if (sumSeats) sumSeats.textContent = `${state.seats} seat(s)`;
      if (sumGateway) sumGateway.textContent = PROVIDER_LABELS[state.provider] || state.provider;
      if (sumTotal) sumTotal.textContent = formatMoney(state.currency, minor);
    }

    function stopPolling() {
      if (state.pollTimer) {
        clearInterval(state.pollTimer);
        state.pollTimer = null;
      }
    }

    function renderPaidFulfillment(order, sub) {
      stopPolling();
      if (!settlementMount) return;
      const emailEnc = encodeURIComponent(order.customer_email);
      const cliActivate = `dblens license activate "${sub.license_key}"`;
      settlementMount.innerHTML = `
        <div class="license-deliver-box" id="order-paid-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="color:var(--good);font-size:1rem;">Payment Confirmed · Ed25519 License Issued</strong>
            <span class="status-badge status-active">${escHtml(order.status)} · ${escHtml(order.provider.toUpperCase())}</span>
          </div>
          <p style="margin:8px 0 6px;font-size:0.86rem;color:var(--ink-secondary);">
            Order <code>${escHtml(order.order_no)}</code> verified via signed HMAC-SHA256 webhook and recorded in SQLite ledger.
            Subscription <code>${escHtml(sub.id)}</code> (${escHtml(sub.tier)} · ${sub.seats} seat(s) · ${escHtml(sub.billing_cycle === "perpetual" ? "Perpetual" : "Valid until " + sub.current_period_end.slice(0, 10))}).
          </p>
          <div style="font-size:0.78rem;font-weight:700;color:var(--ink);margin-top:10px;">Your Offline Ed25519 License Key</div>
          <pre id="issued-license-key" class="license-key-pre">${escHtml(sub.license_key)}</pre>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button type="button" class="btn btn-primary" data-copy-text="${escHtml(sub.license_key)}">Copy License Key</button>
            <button type="button" class="btn btn-outline" data-copy-text="${escHtml(cliActivate)}">Copy CLI Activate</button>
            <a id="btn-go-portal" class="btn btn-accent" href="./portal.html?email=${emailEnc}">Open Subscription Portal →</a>
          </div>
        </div>`;
      bindCopyButtons(settlementMount);
    }

    function renderPendingSettlement(order, gw) {
      if (!settlementMount) return;
      const isQr = order.provider === "alipay" || order.provider === "wechat";
      const brandAccent = order.provider === "alipay" ? "#1677FF" : (order.provider === "wechat" ? "#07C160" : "var(--accent)");
      const qrBlock = isQr && gw && gw.qr_svg
        ? `<div class="qr-stage">
             <div style="font-size:0.86rem;font-weight:700;color:${brandAccent};margin-bottom:10px;">
               ${order.provider === "alipay" ? "Alipay 支付宝 · Scan QR Code to Pay" : "WeChat Pay 微信支付 · Native v3 Scan QR"}
             </div>
             <div class="qr-frame" id="payment-qr-svg">${gw.qr_svg}</div>
             <div style="margin-top:10px;font-family:var(--font-mono);font-size:0.74rem;color:var(--ink-muted);word-break:break-all;">
               ${escHtml(gw.qr_code_uri || order.qr_code_uri || "")}
             </div>
           </div>`
        : `<div class="qr-stage" style="text-align:left;">
             <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
               <strong style="font-size:0.9rem;">${escHtml(PROVIDER_LABELS[order.provider] || order.provider)}</strong>
               <span class="brand-ver">${escHtml((gw && gw.mode || "sandbox").toUpperCase())}</span>
             </div>
             <p style="margin:8px 0 0;font-size:0.84rem;color:var(--ink-secondary);">
               Session ID: <code>${escHtml(order.provider_session_id)}</code><br>
               Amount Due: <strong>${escHtml(formatMoney(order.currency, order.amount_minor))}</strong>
             </p>
             ${gw && gw.mode === "live" && gw.checkout_url ? `<a class="btn btn-accent" style="margin-top:12px;" href="${escHtml(gw.checkout_url)}" target="_blank" rel="noopener">Proceed to Hosted ${escHtml(order.provider.toUpperCase())} Checkout →</a>` : ""}
           </div>`;

      const sandboxBtnLabel = isQr
        ? `Simulate Mobile Scan & Pay (${order.provider === "alipay" ? "Alipay" : "WeChat"} Signed Webhook)`
        : `Complete Sandbox Payment (${order.provider.toUpperCase()} Signed HMAC Webhook)`;

      settlementMount.innerHTML = `
        <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line);" id="order-pending-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-family:var(--font-mono);font-size:0.82rem;font-weight:700;">Order ${escHtml(order.order_no)}</span>
            <span class="status-badge status-pending" id="order-status-pill">PENDING · Polling Webhook</span>
          </div>
          ${qrBlock}
          ${state.sandboxEnabled ? `
            <div style="margin-top:14px;">
              <button type="button" id="btn-sandbox-confirm" class="btn btn-accent" style="width:100%;">
                ${escHtml(sandboxBtnLabel)}
              </button>
              <p style="margin:8px 0 0;font-size:0.78rem;color:var(--ink-muted);">
                Sends a real cryptographically HMAC-SHA256 signed webhook through <code>/api/webhooks/${escHtml(order.provider)}</code> to fulfill SQLite ledger &amp; issue your Ed25519 key.
              </p>
            </div>` : ""}
        </div>`;

      const confirmBtn = document.getElementById("btn-sandbox-confirm");
      if (confirmBtn) {
        confirmBtn.addEventListener("click", async () => {
          confirmBtn.disabled = true;
          confirmBtn.textContent = "Verifying HMAC-SHA256 Webhook & Issuing Ed25519 Key...";
          try {
            const res = await apiJson("/api/sandbox/confirm", {
              method: "POST",
              body: JSON.stringify({ order_no: order.order_no }),
            });
            state.activeOrder = res.order;
            state.activeSub = res.subscription;
            renderPaidFulfillment(res.order, res.subscription);
          } catch (err) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = `Retry Confirmation (${err.message})`;
          }
        });
      }

      stopPolling();
      state.pollTimer = setInterval(async () => {
        try {
          const check = await apiJson(`/api/orders/${encodeURIComponent(order.order_no)}`);
          if (check.order && check.order.status === "PAID" && check.subscription) {
            renderPaidFulfillment(check.order, check.subscription);
          }
        } catch (_) {
          // keep polling silently
        }
      }, 1800);
    }

    // Bind gateway cards
    document.querySelectorAll("[data-gateway]").forEach((card) => {
      card.addEventListener("click", () => {
        const gw = card.getAttribute("data-gateway") || "stripe";
        state.provider = gw;
        if (gw === "alipay" || gw === "wechat") {
          state.currency = "CNY";
        } else if (state.currency === "CNY") {
          state.currency = "USD";
        }
        if (currencySelect) currencySelect.value = state.currency;
        syncGatewayCards();
        renderPlans();
        renderSummary();
      });
    });

    // Seat stepper & currency
    const seatMinus = document.getElementById("seat-minus");
    const seatPlus = document.getElementById("seat-plus");
    if (seatMinus && seatInput) {
      seatMinus.addEventListener("click", () => {
        state.seats = Math.max(1, state.seats - 1);
        seatInput.value = String(state.seats);
        renderSummary();
      });
    }
    if (seatPlus && seatInput) {
      seatPlus.addEventListener("click", () => {
        state.seats = Math.min(500, state.seats + 1);
        seatInput.value = String(state.seats);
        renderSummary();
      });
    }
    if (seatInput) {
      seatInput.addEventListener("input", () => {
        state.seats = Math.max(1, Math.min(500, parseInt(seatInput.value, 10) || 1));
        renderSummary();
      });
    }
    if (currencySelect) {
      currencySelect.addEventListener("change", () => {
        state.currency = currencySelect.value || "USD";
        renderPlans();
        renderSummary();
      });
    }

    // Form submit -> POST /api/checkout/create
    const form = document.getElementById("checkout-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = (emailInput ? emailInput.value : "").trim();
        const fullName = (nameInput ? nameInput.value : "").trim();
        if (!email || !email.includes("@")) {
          if (emailErr) emailErr.textContent = "Please enter a valid work or personal email address.";
          if (emailInput) emailInput.focus();
          return;
        }
        if (emailErr) emailErr.textContent = "";
        localStorage.setItem("dblens-billing-email", email);

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Creating Order in SQLite Ledger...";
        }
        try {
          const data = await apiJson("/api/checkout/create", {
            method: "POST",
            body: JSON.stringify({
              plan_code: state.planCode,
              provider: state.provider,
              email,
              full_name: fullName,
              seats: state.seats,
              currency: state.currency,
            }),
          });
          state.activeOrder = data.order;
          state.activeGateway = data.gateway;
          state.sandboxEnabled = data.sandbox_enabled !== false;
          renderPendingSettlement(data.order, data.gateway);
        } catch (err) {
          if (emailErr) emailErr.textContent = err.message;
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "Create Secure Order & Proceed to Payment";
          }
        }
      });
    }

    syncGatewayCards();
    renderPlans();
    renderSummary();
  }

  /* ==================== SUBSCRIPTION PORTAL CONTROLLER ==================== */
  async function initPortalPage() {
    const root = document.getElementById("dblens-portal-app");
    if (!root) return;

    const params = new URLSearchParams(window.location.search);
    const emailInput = document.getElementById("portal-email-input");
    const lookupForm = document.getElementById("portal-lookup-form");
    const noticeMount = document.getElementById("portal-notice");
    const subsMount = document.getElementById("portal-subs-mount");
    const ordersMount = document.getElementById("portal-orders-mount");

    let currentEmail = params.get("email") || localStorage.getItem("dblens-billing-email") || "";
    if (emailInput && currentEmail) {
      emailInput.value = currentEmail;
    }

    function showNotice(msg, kind = "good") {
      if (!noticeMount) return;
      noticeMount.innerHTML = `<div class="notice-banner is-${kind}">${escHtml(msg)}</div>`;
    }

    async function runSubAction(subId, action, payload = {}) {
      try {
        const res = await apiJson(`/api/subscriptions/${encodeURIComponent(subId)}/${action}`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        const s = res.subscription;
        showNotice(
          `Subscription ${s.id} updated (${action.toUpperCase()}): status=${s.status}, plan=${s.plan_code}, seats=${s.seats}, period_end=${String(s.current_period_end).slice(0, 10)}. Fresh Ed25519 key issued.`,
          "good"
        );
        await loadPortal(currentEmail);
      } catch (err) {
        showNotice(`Action failed: ${err.message}`, "danger");
      }
    }

    async function verifyKeyOnline(key, badgeEl) {
      try {
        const res = await apiJson("/api/license/verify", {
          method: "POST",
          body: JSON.stringify({ license_key: key }),
        });
        if (res.valid) {
          badgeEl.className = "status-badge status-active";
          badgeEl.textContent = `Ed25519 Valid · ${res.tier}${res.is_perpetual ? " (Perpetual)" : ""}`;
        } else {
          badgeEl.className = "status-badge status-cancelled";
          badgeEl.textContent = `Invalid: ${res.error || "failed"}`;
        }
      } catch (err) {
        badgeEl.className = "status-badge status-cancelled";
        badgeEl.textContent = `Verify error: ${err.message}`;
      }
    }

    async function loadPortal(email) {
      const cleaned = (email || "").trim().toLowerCase();
      if (!cleaned || !cleaned.includes("@")) {
        showNotice("Enter the email address used during checkout to inspect your subscriptions and invoices.", "danger");
        return;
      }
      currentEmail = cleaned;
      localStorage.setItem("dblens-billing-email", cleaned);

      try {
        const data = await apiJson(`/api/subscriptions?email=${encodeURIComponent(cleaned)}`);
        const portal = data.portal;
        renderSubscriptions(portal.subscriptions || []);
        renderOrders(portal.orders || []);
      } catch (err) {
        showNotice(`Could not query billing ledger: ${err.message}`, "danger");
      }
    }

    function renderSubscriptions(subs) {
      if (!subsMount) return;
      if (!subs.length) {
        subsMount.innerHTML = `
          <div class="panel-card">
            <p style="margin:0 0 12px;color:var(--ink-secondary);">No subscriptions found for <strong>${escHtml(currentEmail)}</strong> yet.</p>
            <a class="btn btn-accent" href="./checkout.html?email=${encodeURIComponent(currentEmail)}">Purchase DBLens Pro / Team →</a>
          </div>`;
        return;
      }

      subsMount.innerHTML = subs.map((s) => {
        const statusCls = s.status === "CANCELLED"
          ? "status-cancelled"
          : (s.cancel_at_period_end ? "status-pending" : "status-active");
        const statusText = s.cancel_at_period_end && s.status !== "CANCELLED"
          ? `${s.status} (Cancels at Period End)`
          : s.status;
        const isAnnual = s.billing_cycle === "annual";
        const cliCmd = `dblens license activate "${s.license_key}"`;

        return `
          <article class="portal-sub-card" data-sub-id="${escHtml(s.id)}">
            <div class="portal-sub-head">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <h2 style="margin:0;font-size:1.12rem;">${escHtml(s.plan_code.replace(/_/g, " ").toUpperCase())}</h2>
                  <span class="edition-team">${escHtml(s.tier)}</span>
                  <span class="status-badge ${statusCls}">${escHtml(statusText)}</span>
                </div>
                <div style="margin-top:4px;font-family:var(--font-mono);font-size:0.78rem;color:var(--ink-muted);">
                  ID: ${escHtml(s.id)} · Provider: ${escHtml(s.provider.toUpperCase())} (${escHtml(s.provider_sub_id)})
                </div>
              </div>
              <span class="status-badge status-neutral" id="verify-badge-${escHtml(s.id)}">Ed25519 Signed</span>
            </div>

            <div class="portal-meta-grid">
              <div class="portal-meta-item"><span>Billing Cycle</span><strong>${escHtml(s.billing_cycle)}</strong></div>
              <div class="portal-meta-item"><span>Licensed Seats</span><strong>${escHtml(s.seats)} seat(s)</strong></div>
              <div class="portal-meta-item"><span>Period Start</span><strong>${escHtml(String(s.current_period_start).slice(0, 10))}</strong></div>
              <div class="portal-meta-item"><span>Period End</span><strong>${escHtml(s.billing_cycle === "perpetual" ? "Perpetual (No Expiry)" : String(s.current_period_end).slice(0, 10))}</strong></div>
            </div>

            <div style="font-size:0.78rem;font-weight:700;color:var(--ink-secondary);">Ed25519 License Key</div>
            <pre class="license-key-pre">${escHtml(s.license_key)}</pre>

            <div class="portal-actions">
              <button type="button" class="btn btn-primary" data-copy-text="${escHtml(s.license_key)}">Copy Key</button>
              <button type="button" class="btn btn-outline" data-copy-text="${escHtml(cliCmd)}">Copy CLI Activate</button>
              <button type="button" class="btn btn-outline" data-verify-key="${escHtml(s.license_key)}" data-verify-target="verify-badge-${escHtml(s.id)}">Verify Ed25519 Signature</button>
              ${isAnnual ? `<button type="button" class="btn btn-accent" data-sub-action="renew" data-sub-target="${escHtml(s.id)}">Renew (+1 Year)</button>` : ""}
              ${s.tier !== "TEAM"
                ? `<button type="button" class="btn btn-outline" data-sub-action="upgrade-team" data-sub-target="${escHtml(s.id)}">Upgrade to Team (5 Seats)</button>`
                : `<button type="button" class="btn btn-outline" data-sub-action="add-seats" data-sub-target="${escHtml(s.id)}" data-cur-seats="${s.seats}" data-plan-code="${escHtml(s.plan_code)}">Add +5 Seats</button>`}
              ${isAnnual ? (!s.cancel_at_period_end && s.status !== "CANCELLED"
                ? `<button type="button" class="btn btn-outline" data-sub-action="cancel" data-sub-target="${escHtml(s.id)}" style="color:var(--danger);border-color:var(--danger);">Cancel Renewal</button>`
                : `<button type="button" class="btn btn-accent" data-sub-action="resume" data-sub-target="${escHtml(s.id)}">Resume Subscription</button>`) : ""}
            </div>
          </article>`;
      }).join("");

      bindCopyButtons(subsMount);

      subsMount.querySelectorAll("[data-verify-key]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.getAttribute("data-verify-key") || "";
          const badge = document.getElementById(btn.getAttribute("data-verify-target") || "");
          if (badge) verifyKeyOnline(key, badge);
        });
      });

      subsMount.querySelectorAll("[data-sub-action]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-sub-target") || "";
          const act = btn.getAttribute("data-sub-action") || "";
          if (act === "renew") runSubAction(id, "renew");
          else if (act === "cancel") runSubAction(id, "cancel", { immediate: false });
          else if (act === "resume") runSubAction(id, "resume");
          else if (act === "upgrade-team") runSubAction(id, "upgrade", { plan_code: "team_annual", seats: 5 });
          else if (act === "add-seats") {
            const cur = parseInt(btn.getAttribute("data-cur-seats") || "5", 10);
            const plan = btn.getAttribute("data-plan-code") || "team_annual";
            runSubAction(id, "upgrade", { plan_code: plan, seats: cur + 5 });
          }
        });
      });
    }

    function renderOrders(orders) {
      if (!ordersMount) return;
      if (!orders.length) {
        ordersMount.innerHTML = `<p style="color:var(--ink-muted);margin:0;">No payment orders recorded for this email yet.</p>`;
        return;
      }
      ordersMount.innerHTML = `
        <div class="engine-table-wrap">
          <table class="engine-table">
            <thead>
              <tr>
                <th>Order No</th>
                <th>Plan</th>
                <th>Gateway</th>
                <th>Seats</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Paid At</th>
              </tr>
            </thead>
            <tbody>
              ${orders.map((o) => `
                <tr>
                  <td><code>${escHtml(o.order_no)}</code></td>
                  <td>${escHtml(o.plan_code)}</td>
                  <td>${escHtml(o.provider.toUpperCase())}</td>
                  <td>${escHtml(o.seats)}</td>
                  <td style="font-family:var(--font-mono);font-weight:600;">${escHtml(formatMoney(o.currency, o.amount_minor))}</td>
                  <td><span class="status-badge ${o.status === "PAID" ? "status-active" : "status-pending"}">${escHtml(o.status)}</span></td>
                  <td style="font-family:var(--font-mono);font-size:0.8rem;">${escHtml(o.paid_at ? o.paid_at.slice(0, 19).replace("T", " ") : "—")}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`;
    }

    if (lookupForm) {
      lookupForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (emailInput) loadPortal(emailInput.value);
      });
    }

    if (currentEmail) {
      loadPortal(currentEmail);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initCheckoutPage();
    initPortalPage();
  });
})();
