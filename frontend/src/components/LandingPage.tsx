import { useState } from "react";
import { FlowPinLogo } from "./FlowPinLogo";

interface LandingPageProps {
  onOpenAuth: (mode?: "login" | "register") => void;
}

const CAPABILITIES = [
  {
    title: "Find Every Flag in Code",
    desc: "See the exact file and line number where every Flagsmith flag is checked.",
  },
  {
    title: "Ignore Commented-Out Code",
    desc: "Skips comments and test files so you only see real, active flag usage.",
  },
  {
    title: "Spot Missing Flags",
    desc: "Instantly see flags written in code that haven't been created in Flagsmith yet.",
  },
  {
    title: "See What Else Is Affected",
    desc: "Trace which pages and components import a flagged file before you toggle it.",
  },
  {
    title: "Save Release Snapshots",
    desc: "Record your Flagsmith environment settings alongside the exact code commit.",
  },
  {
    title: "Auto-Sync on Code Push",
    desc: "Keep your flag map up to date automatically whenever your team pushes code.",
  },
  {
    title: "Safe Credential Storage",
    desc: "Your GitHub and Flagsmith tokens stay encrypted and never leave the server.",
  },
  {
    title: "Private Team Workspaces",
    desc: "Each account sees only its own connected repositories, scans, and snapshots.",
  },
];

const STEPS = [
  {
    title: "1. Connect GitHub & Flagsmith",
    desc: "Sign in, link your GitHub repositories, and paste your Flagsmith project token.",
    previewTitle: "Connected Accounts",
    previewItems: [
      { label: "GitHub Account", status: "Connected" },
      { label: "Flagsmith Project", status: "Connected" },
      { label: "Workspace", status: "Ready" },
    ],
  },
  {
    title: "2. Pick Your Repository & Branch",
    desc: "Choose the repo and branch you want to inspect before a release or cleanup.",
    previewTitle: "Selected Target",
    previewItems: [
      { label: "Repository", status: "org/web-app" },
      { label: "Branch", status: "release/v2.4" },
      { label: "Latest Commit", status: "a91f3c8" },
    ],
  },
  {
    title: "3. Scan & Compare With Flagsmith",
    desc: "FlowPin finds every flag in your code, checks if it exists in Flagsmith, and maps impacted files.",
    previewTitle: "Scan Summary",
    previewItems: [
      { label: "show_demo_btn", status: "In Flagsmith (3 files)" },
      { label: "beta_checkout", status: "Missing in Flagsmith" },
      { label: "Related files affected", status: "4 pages" },
    ],
  },
  {
    title: "4. Save a Release Snapshot",
    desc: "Save a clear record of your Flagsmith environment flags for that release commit.",
    previewTitle: "Release Snapshot",
    previewItems: [
      { label: "Environment", status: "Production" },
      { label: "Captured Flags", status: "14 flags saved" },
      { label: "Status", status: "COMPLETED" },
    ],
  },
];

const FAQS = [
  {
    q: "I already use Flagsmith. Why do I need FlowPin?",
    a: "Flagsmith is built to manage and toggle flags at runtime, but it cannot see inside your GitHub code. FlowPin sits on top of Flagsmith to show you where each flag lives in code, which files depend on it, and which flags in code are missing from Flagsmith.",
  },
  {
    q: "Does FlowPin replace Flagsmith?",
    a: "No—FlowPin is a companion for Flagsmith. You keep managing and toggling your flags in Flagsmith, while FlowPin gives your team code-level visibility and release history.",
  },
  {
    q: "Does FlowPin change my code or production Flagsmith flags?",
    a: "No. Scanning your repository is completely read-only, and FlowPin never toggles your live Flagsmith flags on its own.",
  },
  {
    q: "How does FlowPin know which files are affected by a flag?",
    a: "First it finds every file that checks the flag directly, then it follows your project imports to show which other components or pages depend on that file.",
  },
  {
    q: "Are my GitHub and Flagsmith tokens safe?",
    a: "Yes. Your tokens are verified and encrypted on the server, never exposed in the browser, and strictly isolated to your own account.",
  },
  {
    q: "Who is FlowPin built for?",
    a: "Anyone using Flagsmith—engineers, tech leads, and release managers—who wants to toggle or clean up feature flags with confidence.",
  },
];

export function LandingPage({ onOpenAuth }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const currentStep = STEPS[activeStep] ?? STEPS[0]!;

  return (
    <div className="lp-page">
      {/* Simple Floating Pill Navbar */}
      <div className="lp-nav-wrap">
        <header className="lp-nav">
          <a href="#top" className="lp-brand">
            <FlowPinLogo size={30} />
          </a>

          <nav className="lp-links" aria-label="Landing Navigation">
            <a href="#why-flowpin">Why FlowPin</a>
            <a href="#workflow">How It Works</a>
            <a href="#faq">FAQ</a>
          </nav>

          <div className="lp-nav-actions">
            <button type="button" className="secondary" onClick={() => onOpenAuth("login")}>
              Sign In
            </button>
            <button type="button" onClick={() => onOpenAuth("register")}>
              Open App <span className="pill-arrow">→</span>
            </button>
          </div>

          <button
            type="button"
            className="secondary lp-mobile-toggle"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? "Close" : "Menu"}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="lp-mobile-drawer">
            <a href="#why-flowpin" onClick={() => setMobileMenuOpen(false)}>Why FlowPin</a>
            <a href="#workflow" onClick={() => setMobileMenuOpen(false)}>How It Works</a>
            <a href="#faq" onClick={() => setMobileMenuOpen(false)}>FAQ</a>
            <button type="button" onClick={() => onOpenAuth("register")}>
              Open App <span className="pill-arrow">→</span>
            </button>
          </div>
        )}
      </div>

      {/* Hero */}
      <section id="top" className="lp-hero">
        <div className="lp-container">
          <h1>Know Where Every Feature Flag Lives Before You Toggle It</h1>
          <p className="lp-hero-sub">
            Flagsmith controls your flags. FlowPin connects to your GitHub code so you know which
            files use each flag, what else will be affected, and which flags are out of sync.
          </p>

          <div className="lp-hero-ctas" style={{ marginBottom: 0 }}>
            <button type="button" onClick={() => onOpenAuth("register")}>
              Start Free Scan <span className="pill-arrow">→</span>
            </button>
            <button type="button" className="secondary" onClick={() => onOpenAuth("login")}>
              Sign In to Dashboard
            </button>
          </div>
        </div>
      </section>

      {/* Why FlowPin + Flagsmith (What Flagsmith Doesn't Have) */}
      <section id="why-flowpin" className="lp-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2>What Flagsmith does—and what FlowPin adds on top</h2>
            <p>
              Flagsmith excels at managing and serving flags. FlowPin fills the codebase visibility gap
              so your team never toggles a flag blindly.
            </p>
          </div>

          <div className="lp-cards-3">
            <article className="lp-card">
              <div>
                <span className="badge" style={{ marginBottom: "0.65rem" }}>Flagsmith</span>
                <h3>Great at Runtime Control</h3>
                <p>
                  Create flags, target users, and toggle environments in real time—without knowing what
                  your GitHub codebase looks like.
                </p>
              </div>
              <div className="lp-mini-preview">
                <div className="lp-mini-row">
                  <span>Environment toggles</span>
                  <span className="badge ok">Included</span>
                </div>
                <div className="lp-mini-row">
                  <span>Knows which code files use a flag</span>
                  <span className="badge warn">Not in Flagsmith</span>
                </div>
              </div>
            </article>

            <article className="lp-card">
              <div>
                <span className="badge warn" style={{ marginBottom: "0.65rem" }}>The Missing Gap</span>
                <h3>Blind Spots Before Toggling</h3>
                <p>
                  Before enabling or deleting a flag in Flagsmith, teams often grep manually to guess
                  which screens or modules might break.
                </p>
              </div>
              <div className="lp-mini-preview">
                <div className="lp-mini-row">
                  <span>Hidden downstream imports</span>
                  <span className="badge err">Risky</span>
                </div>
                <div className="lp-mini-row">
                  <span>Unmatched flags in code</span>
                  <span className="badge warn">Hard to spot</span>
                </div>
              </div>
            </article>

            <article className="lp-card">
              <div>
                <span className="badge ok" style={{ marginBottom: "0.65rem" }}>FlowPin + Flagsmith</span>
                <h3>Full Code-to-Flag Clarity</h3>
                <p>
                  FlowPin scans your repository, matches every reference against Flagsmith, maps impacted
                  files, and saves release snapshots.
                </p>
              </div>
              <div className="lp-mini-preview">
                <div className="lp-mini-row">
                  <span>Exact file &amp; line impact</span>
                  <span className="badge ok">Mapped</span>
                </div>
                <div className="lp-mini-row">
                  <span>Release flag snapshot</span>
                  <span className="badge ok">Saved</span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Dark Contrast Banner */}
      <section className="lp-section" style={{ paddingTop: 0 }}>
        <div className="lp-container">
          <div className="lp-dark-banner">
            <h2>Toggle Flagsmith flags with complete confidence</h2>
            <p>
              Your GitHub and Flagsmith tokens stay encrypted and private to your account. FlowPin
              never alters your code or production flags without your action.
            </p>
            <div className="lp-dark-points">
              <span>✓ Read-Only Code Scanning</span>
              <span>✓ Encrypted Account Tokens</span>
              <span>✓ Private Per-User Workspaces</span>
            </div>
            <button type="button" className="lp-btn-light" onClick={() => onOpenAuth("register")}>
              Try FlowPin With Flagsmith →
            </button>
          </div>
        </div>
      </section>

      {/* 8-Card Capability Grid */}
      <section className="lp-section lp-section-warm">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2>Built to make Flagsmith easier for your whole team</h2>
            <p>Clear answers for every flag, every branch, and every release.</p>
          </div>

          <div className="lp-grid-4">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title} className="lp-cap-card">
                <span className="badge">FlowPin</span>
                <h3>{cap.title}</h3>
                <p>{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4-Step Interactive Workflow */}
      <section id="workflow" className="lp-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2>How FlowPin works in four simple steps</h2>
            <p>Connect Flagsmith and GitHub once, then inspect any branch anytime.</p>
          </div>

          <div className="lp-steps-grid">
            <div className="lp-steps-visual">
              <div className="lp-card" style={{ marginBottom: 0 }}>
                <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
                  <strong>{currentStep.previewTitle}</strong>
                  <span className="badge ok">Live Preview</span>
                </div>
                {currentStep.previewItems.map((item) => (
                  <div key={item.label} className="lp-mini-row">
                    <span>{item.label}</span>
                    <code>{item.status}</code>
                  </div>
                ))}
              </div>
            </div>

            <div>
              {STEPS.map((step, idx) => (
                <div
                  key={step.title}
                  className={`lp-step-item ${activeStep === idx ? "active" : ""}`}
                  onClick={() => setActiveStep(idx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setActiveStep(idx);
                  }}
                >
                  <strong style={{ display: "block", fontSize: "0.94rem" }}>{step.title}</strong>
                  <span className="muted">{step.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Accordion */}
      <section id="faq" className="lp-section" style={{ paddingTop: "1.5rem" }}>
        <div className="lp-container">
          <div className="lp-section-head">
            <h2>Frequently asked questions</h2>
          </div>

          <div className="lp-faq-list">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="lp-faq-item">
                  <button
                    type="button"
                    className="lp-faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                  >
                    <span>{item.q}</span>
                    <span>{isOpen ? "−" : "+"}</span>
                  </button>
                  <div className={`lp-faq-panel ${isOpen ? "open" : ""}`}>
                    <div className="lp-faq-panel-inner">
                      <p>{item.a}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="lp-section" style={{ paddingTop: "1rem" }}>
        <div className="lp-container">
          <div className="lp-cta-box">
            <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.65rem" }}>
              Give your Flagsmith team full codebase clarity
            </h2>
            <p className="muted" style={{ maxWidth: "480px", margin: "0 auto 1.25rem" }}>
              Sign in to connect GitHub and Flagsmith, run your first scan, and see every flag's impact in seconds.
            </p>
            <div className="lp-hero-ctas" style={{ marginBottom: 0 }}>
              <button type="button" onClick={() => onOpenAuth("register")}>
                Get Started <span className="pill-arrow">→</span>
              </button>
              <button type="button" className="secondary" onClick={() => onOpenAuth("login")}>
                Sign In
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <FlowPinLogo size={26} />
          <span>© 2026 FlowPin</span>
        </div>
      </footer>
    </div>
  );
}
