/**
 * DBLens Billing & Subscription Cloudflare Worker
 *
 * Lightweight serverless API backing https://dblens-home.github.io/dblens/
 * Supports CORS for GitHub Pages and implements the /api/* contract used by
 * website/assets/js/billing.js.
 *
 * Note: Orders and subscriptions are currently stored in-memory per isolate
 * for sandbox/demo verification. For persistent production billing, bind a
 * Cloudflare D1 database or KV namespace and configure real payment provider
 * webhook secrets (Stripe / Paddle / Alipay / WeChat Pay).
 */

const PLANS = [
  {
    code: "pro_annual",
    name: "DBLens Pro (Annual)",
    tier: "PRO",
    billing_cycle: "annual",
    price_usd_cents: 3900,
    price_cny_cents: 26900,
    price_jpy: 5800,
    price_eur_cents: 3600,
    default_seats: 1,
  },
  {
    code: "pro_perpetual",
    name: "DBLens Pro (Perpetual)",
    tier: "PRO",
    billing_cycle: "perpetual",
    price_usd_cents: 7900,
    price_cny_cents: 59900,
    price_jpy: 11800,
    price_eur_cents: 7400,
    default_seats: 1,
  },
  {
    code: "team_annual",
    name: "DBLens Team (Annual)",
    tier: "TEAM",
    billing_cycle: "annual",
    price_usd_cents: 9900,
    price_cny_cents: 69900,
    price_jpy: 14800,
    price_eur_cents: 9200,
    default_seats: 5,
  },
  {
    code: "team_perpetual",
    name: "DBLens Team (Perpetual)",
    tier: "TEAM",
    billing_cycle: "perpetual",
    price_usd_cents: 19900,
    price_cny_cents: 168000,
    price_jpy: 29800,
    price_eur_cents: 18500,
    default_seats: 5,
  },
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const orders = new Map();
const subscriptions = new Map();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function randomId(prefix) {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${hex}`;
}

function priceFor(plan, currency, seats) {
  const s = Math.max(1, Number(seats) || 1);
  const c = (currency || "USD").toUpperCase();
  if (c === "CNY") return plan.price_cny_cents * s;
  if (c === "JPY") return plan.price_jpy * s;
  if (c === "EUR") return plan.price_eur_cents * s;
  return plan.price_usd_cents * s;
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      // Health check
      if (path === "/" || path === "/health" || path === "/api/health") {
        return json({ ok: true, service: "dblens-billing-worker", mode: "sandbox" });
      }

      // GET /api/plans
      if (request.method === "GET" && path === "/api/plans") {
        return json({
          ok: true,
          sandbox_enabled: true,
          gateways: {
            stripe: "sandbox",
            paddle: "sandbox",
            alipay: "sandbox",
            wechat: "sandbox",
          },
          plans: PLANS,
        });
      }

      // POST /api/checkout/create
      if (request.method === "POST" && path === "/api/checkout/create") {
        const body = await request.json().catch(() => ({}));
        const plan = PLANS.find((p) => p.code === body.plan_code) || PLANS[1];
        const seats = Math.max(1, Number(body.seats) || plan.default_seats || 1);
        const currency = (body.currency || "USD").toUpperCase();
        const provider = (body.provider || "stripe").toLowerCase();
        const email = String(body.email || "").trim();
        if (!email) return json({ ok: false, error: "Email is required" }, 400);

        const orderNo = randomId("DBL");
        const order = {
          order_no: orderNo,
          plan_code: plan.code,
          plan_name: plan.name,
          tier: plan.tier,
          billing_cycle: plan.billing_cycle,
          provider,
          currency,
          amount_minor: priceFor(plan, currency, seats),
          seats,
          email,
          customer_name: body.name || "",
          status: "PENDING",
          created_at: new Date().toISOString(),
        };
        orders.set(orderNo, order);

        return json({
          ok: true,
          order,
          gateway: {
            provider,
            mode: "sandbox",
            message: "Sandbox checkout created. Use /api/sandbox/confirm to simulate payment.",
          },
        });
      }

      // POST /api/sandbox/confirm
      if (request.method === "POST" && path === "/api/sandbox/confirm") {
        const body = await request.json().catch(() => ({}));
        const orderNo = body.order_no;
        const order = orders.get(orderNo);
        if (!order) return json({ ok: false, error: "Order not found" }, 404);

        order.status = "PAID";
        order.paid_at = new Date().toISOString();

        const subId = randomId("SUB");
        const licenseKey = `${randomId("DBLK")}-${randomId("PRO")}`;
        const sub = {
          id: subId,
          order_no: order.order_no,
          email: order.email,
          plan_code: order.plan_code,
          plan_name: order.plan_name,
          tier: order.tier,
          billing_cycle: order.billing_cycle,
          seats: order.seats,
          status: "ACTIVE",
          license_key: licenseKey,
          created_at: new Date().toISOString(),
        };
        subscriptions.set(subId, sub);
        order.subscription_id = subId;

        return json({ ok: true, order, subscription: sub });
      }

      // GET /api/orders/:orderNo
      if (request.method === "GET" && path.startsWith("/api/orders/")) {
        const orderNo = decodeURIComponent(path.slice("/api/orders/".length));
        const order = orders.get(orderNo);
        if (!order) return json({ ok: false, error: "Order not found" }, 404);
        const subscription = order.subscription_id ? subscriptions.get(order.subscription_id) || null : null;
        return json({ ok: true, order, subscription });
      }

      // GET /api/subscriptions?email=...
      if (request.method === "GET" && path === "/api/subscriptions") {
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return json({ ok: false, error: "Email query parameter is required" }, 400);
        const list = Array.from(subscriptions.values()).filter(
          (s) => s.email.toLowerCase() === email
        );
        return json({ ok: true, subscriptions: list });
      }

      // POST /api/subscriptions/:subId/:action
      const subActionMatch = path.match(/^\/api\/subscriptions\/([^/]+)\/(cancel|resume|refund)$/);
      if (request.method === "POST" && subActionMatch) {
        const subId = decodeURIComponent(subActionMatch[1]);
        const action = subActionMatch[2];
        const sub = subscriptions.get(subId);
        if (!sub) return json({ ok: false, error: "Subscription not found" }, 404);
        if (action === "cancel") sub.status = "CANCELED";
        if (action === "resume") sub.status = "ACTIVE";
        if (action === "refund") sub.status = "REFUNDED";
        return json({ ok: true, subscription: sub });
      }

      // POST /api/license/verify
      if (request.method === "POST" && path === "/api/license/verify") {
        const body = await request.json().catch(() => ({}));
        const key = String(body.license_key || "").trim();
        const sub = Array.from(subscriptions.values()).find((s) => s.license_key === key);
        if (!sub || sub.status !== "ACTIVE") {
          return json({ ok: true, valid: false, status: sub ? sub.status : "NOT_FOUND" });
        }
        return json({
          ok: true,
          valid: true,
          tier: sub.tier,
          plan_code: sub.plan_code,
          seats: sub.seats,
          email: sub.email,
        });
      }

      return json({ ok: false, error: "Not found" }, 404);
    } catch (err) {
      return json({ ok: false, error: err && err.message ? err.message : "Internal error" }, 500);
    }
  },
};
