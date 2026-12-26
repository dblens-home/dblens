/* DBLens Official Website — Minimal, Zero-Dependency Interaction Controller */
(() => {
  // 1. Light / Dark Theme Toggle (Default: Warm Architectural Light)
  const root = document.documentElement;
  const savedTheme = localStorage.getItem("dblens-web-theme");
  if (savedTheme === "dark") {
    root.setAttribute("data-theme", "dark");
  }

  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      if (next === "dark") {
        root.setAttribute("data-theme", "dark");
      } else {
        root.removeAttribute("data-theme");
      }
      localStorage.setItem("dblens-web-theme", next);
      btn.setAttribute(
        "aria-label",
        next === "dark" ? "Switch to light theme" : "Switch to dark theme"
      );
    });
  });

  // 2. Mobile Navigation Drawer
  const mobileBtn = document.getElementById("mobile-nav-btn");
  const navLinks = document.getElementById("primary-nav-links");
  if (mobileBtn && navLinks) {
    mobileBtn.addEventListener("click", () => {
      const open = navLinks.classList.toggle("open");
      mobileBtn.setAttribute("aria-expanded", String(open));
    });
  }

  // 3. Stage Tabs (Hero Interactive Window)
  const stageTabs = document.querySelectorAll(".stage-tab");
  const stagePanels = document.querySelectorAll(".stage-panel");
  const chromeTitle = document.getElementById("stage-chrome-title");
  stageTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-stage");
      const title = tab.getAttribute("data-chrome-title");
      stageTabs.forEach((t) => {
        t.classList.toggle("active", t === tab);
        t.setAttribute("aria-selected", String(t === tab));
      });
      stagePanels.forEach((p) => {
        p.classList.toggle("active", p.id === `stage-${target}`);
      });
      if (chromeTitle && title) {
        chromeTitle.textContent = title;
      }
    });
  });

  // 4. Interactive Agent CLI Sandbox (integrated `dblens` CLI Dry-Run -> Snapshot -> Rollback)
  const cliOut = document.getElementById("cli-stage-output");
  const cliLog = document.getElementById("cli-stage-log");
  const cliDryBtn = document.getElementById("cli-step-dryrun");
  const cliYesBtn = document.getElementById("cli-step-exec");
  const cliRbBtn = document.getElementById("cli-step-rollback");
  if (cliOut && cliLog && cliDryBtn && cliYesBtn && cliRbBtn) {
    cliDryBtn.addEventListener("click", () => {
      cliOut.textContent =
`$ dblens query sqlite-commerce "DELETE FROM orders WHERE status = 'FAILED';" --json
{
  "ok": false,
  "exit_code": 2,
  "error": "Safety Guardrail: mutating SQL (DELETE affecting 1 rows, risk HIGH) requires --yes.",
  "details": {
    "blast_radius": { "table_name": "orders", "affected_rows": 1, "total_table_rows": 14, "impact_pct": 7.1 }
  }
}`;
      cliLog.className = "sandbox-log is-warn";
      cliLog.textContent = "Exit code 2: Agent prevented from unconfirmed deletion. Exact blast radius returned as structured JSON.";
    });

    cliYesBtn.addEventListener("click", () => {
      cliOut.textContent =
`$ dblens query sqlite-commerce "DELETE FROM orders WHERE status = 'FAILED';" --yes --json
{
  "ok": true,
  "is_dml": true,
  "rows_affected": 1,
  "execution_ms": 0.42,
  "snapshot_id": "snap-20261225-200412"
}`;
      cliLog.className = "sandbox-log is-good";
      cliLog.textContent = "Executed cleanly with automatic Time Machine pre-image snapshot (snap-20261225-200412) and SHA-256 audit entry.";
    });

    cliRbBtn.addEventListener("click", () => {
      cliOut.textContent =
`$ dblens time-machine rollback snap-20261225-200412 --yes --json
{
  "ok": true,
  "snapshot_id": "snap-20261225-200412",
  "table": "orders",
  "rows_restored": 1
}
$ dblens audit verify --json
{ "ok": true, "verification": { "valid": true, "chained_events": 4, "message": "SHA-256 chain verified." } }`;
      cliLog.className = "sandbox-log is-good";
      cliLog.textContent = "Row ORD-20261224-007 restored via transactional rollback; SHA-256 compliance audit chain intact.";
    });
  }

  // 5. Safe-Prod Time Machine Live Sandbox (Hero Stage + Feature Spread)
  const bindTimeMachine = (deleteId, rollbackId, rowId, statusId) => {
    const delBtn = document.getElementById(deleteId);
    const rbBtn = document.getElementById(rollbackId);
    const row = document.getElementById(rowId);
    const log = document.getElementById(statusId);
    if (!delBtn || !rbBtn || !row || !log) return;

    delBtn.addEventListener("click", () => {
      row.classList.add("row-struck");
      log.classList.remove("is-good");
      log.classList.add("is-warn");
      log.textContent =
        "Pre-image snapshot snap-20261225 captured (1 row affected: ORD-20261224-003) — click Rollback to restore.";
      rbBtn.disabled = false;
    });

    rbBtn.addEventListener("click", () => {
      row.classList.remove("row-struck");
      log.classList.remove("is-warn");
      log.classList.add("is-good");
      log.textContent =
        "Rolled back via INSERT OR REPLACE transaction: ORD-20261224-003 ($12,900.00) restored with zero data loss.";
    });
  };
  bindTimeMachine("tm-stage-del", "tm-stage-rb", "tm-stage-row", "tm-stage-log");
  bindTimeMachine("tm-spread-del", "tm-spread-rb", "tm-spread-row", "tm-spread-log");

  // 6. Visual EXPLAIN Auto Index Advisor A/B Benchmark
  const bindExplainDemo = (btnId, planId, logId) => {
    const btn = document.getElementById(btnId);
    const plan = document.getElementById(planId);
    const log = document.getElementById(logId);
    if (!btn || !plan || !log) return;

    let optimized = false;
    btn.addEventListener("click", () => {
      optimized = !optimized;
      if (optimized) {
        plan.innerHTML =
          '<span class="pill-tag pill-good">SEARCH orders USING INDEX idx_orders_status_total</span>' +
          ' &nbsp;·&nbsp; <strong>0.8 ms</strong> (0 hotspots)';
        log.classList.remove("is-warn");
        log.classList.add("is-good");
        log.textContent =
          "A/B Benchmark: 18.4 ms (SCAN) -> 0.8 ms (INDEX SEARCH) · 23.0x faster.";
        btn.textContent = "Reset to Before";
      } else {
        plan.innerHTML =
          '<span class="pill-tag pill-danger">SCAN orders + USE TEMP B-TREE FOR ORDER BY</span>' +
          ' &nbsp;·&nbsp; <strong>18.4 ms</strong> (2 hotspots)';
        log.classList.remove("is-good");
        log.classList.add("is-warn");
        log.textContent =
          "Full table scan & temporary sort detected. Click Apply Index & Re-Test to measure speedup.";
        btn.textContent = "Apply Index & Re-Test";
      }
    });
  };
  bindExplainDemo("idx-stage-btn", "idx-stage-plan", "idx-stage-log");
  bindExplainDemo("idx-spread-btn", "idx-spread-plan", "idx-spread-log");

  // 7. Pricing Billing Mode Switcher (Locale-Aware)
  const billingBtns = document.querySelectorAll(".billing-btn");
  const proVal = document.getElementById("pro-price-val");
  const proCycle = document.getElementById("pro-price-cycle");
  const teamVal = document.getElementById("team-price-val");
  const teamCycle = document.getElementById("team-price-cycle");

  window.updateDblensBilling = (mode) => {
    const dict = window.DBLENS_I18N || {};
    const curLang = localStorage.getItem("dblens-web-lang") || "en";
    const pack = dict[curLang] || dict.en;
    if (!pack || !proVal || !proCycle || !teamVal || !teamCycle) return;
    const proCta = document.getElementById("pro-checkout-cta");
    const teamCta = document.getElementById("team-checkout-cta");
    if (mode === "perpetual") {
      proVal.textContent = pack.pro_perp_val;
      proCycle.textContent = pack.pro_perp_cycle;
      teamVal.textContent = pack.team_perp_val;
      teamCycle.textContent = pack.team_perp_cycle;
      if (proCta) proCta.setAttribute("href", "./checkout.html?plan=pro_perpetual");
      if (teamCta) teamCta.setAttribute("href", "./checkout.html?plan=team_perpetual");
    } else {
      proVal.textContent = pack.pro_ann_val;
      proCycle.textContent = pack.pro_ann_cycle;
      teamVal.textContent = pack.team_ann_val;
      teamCycle.textContent = pack.team_ann_cycle;
      if (proCta) proCta.setAttribute("href", "./checkout.html?plan=pro_annual");
      if (teamCta) teamCta.setAttribute("href", "./checkout.html?plan=team_annual");
    }
  };

  billingBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-billing") || "perpetual";
      billingBtns.forEach((b) => b.classList.toggle("active", b === btn));
      window.updateDblensBilling(mode);
    });
  });

  // 8. FAQ Accordion
  document.querySelectorAll(".faq-q").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = btn.closest(".faq-item");
      if (!item) return;
      const open = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });
  });

  // 9. Copy Command Buttons
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = btn.getAttribute("data-copy") || "";
      if (navigator.clipboard && text) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      const prev = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => {
        btn.textContent = prev;
      }, 1500);
    });
  });
})();
