import ExtPay, { User } from "extpay";

const extpay = ExtPay("igcleaner");
const TRIAL_MS = 180000; // 30 minutes

type StartPayload = { mode: "paid" | "trial"; trialExpiresAt?: number | null };
type Entitlement =
  | { state: "paid" }
  | { state: "trial_active"; trialExpiresAt: number | null }
  | { state: "trial_expired"; trialExpiresAt: number | null }
  | { state: "none" };

async function getActiveTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab");
  return tab.id;
}

async function sendToActiveTab(msg: unknown) {
  const tabId = await getActiveTabId();
  return chrome.tabs.sendMessage(tabId, msg);
}

const btnStart = document.getElementById("startBtn") as HTMLButtonElement;
const btnStop = document.getElementById("stopBtn") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement | null;
const paywall = document.getElementById("paywall") as HTMLDivElement | null;
const trialBtn = document.getElementById("trialBtn") as HTMLButtonElement | null;
const payBtn = document.getElementById("payBtn") as HTMLButtonElement | null;
const cancelPaywallBtn = document.getElementById("cancelPaywallBtn") as HTMLButtonElement | null;

const resetWarning = () => {
  if (statusEl) {
    statusEl.innerText = "";
    statusEl.style.color = "var(--ig-sub)";
    statusEl.style.display = "none";
  }
  hidePaywall();
};

const showWarning = (text: string, color = "red") => {
  if (!statusEl) return;
  statusEl.style.display = "block";
  statusEl.innerText = text;
  statusEl.style.color = color;
};

const showPaywall = (message?: string) => {
  if (paywall) paywall.hidden = false;
  if (message) showWarning(message, "var(--ig-text)");
};

const hidePaywall = () => {
  if (paywall) paywall.hidden = true;
};

function computeEntitlement(user: User): Entitlement {
  if (user.paid) return { state: "paid" };

  const trialStartMs = user.trialStartedAt ? new Date(user.trialStartedAt).getTime() : null;
  const trialExpiresAt = trialStartMs ? trialStartMs + TRIAL_MS : null;
  if (trialExpiresAt && Date.now() < trialExpiresAt) {
    return { state: "trial_active", trialExpiresAt };
  }
  if (trialExpiresAt && Date.now() >= trialExpiresAt) {
    return { state: "trial_expired", trialExpiresAt };
  }
  return { state: "none" };
}

async function startCleaner(payload: StartPayload) {
  try {
    await sendToActiveTab({ type: "START", payload });
    resetWarning();
  } catch (e) {
    console.log(`[IGCleaner.popup] Failed to send START: ${e}`);
    //showWarning("Couldn't start. Open the IG likes page and try again.");
  }
}

btnStart.addEventListener("click", async () => {
  resetWarning();

  let user: User | null = null;
  try {
    user = await extpay.getUser();
  } catch (e) {
    console.log(`[IGCleaner.popup] Failed to get user payment status ${e}`);
    showWarning("Issue checking payment. Try again, or contact support@roman.fyi");
    return;
  }

  const ent = computeEntitlement(user);
  if (ent.state === "paid") {
    await startCleaner({ mode: "paid" });
    return;
  }

  if (ent.state === "trial_active") {
    await startCleaner({ mode: "trial", trialExpiresAt: ent.trialExpiresAt ?? null });
    return;
  }

  if (ent.state === "trial_expired") {
    showPaywall("Your 30-minute trial has ended. Log in / pay to keep cleaning.");
    return;
  }

  showPaywall("Start a 30-minute free trial or log in to continue.");
});

btnStop.addEventListener("click", async () => {
  try {
    await sendToActiveTab({ type: "STOP" });
  } catch (e) {
    console.log(`[IGCleaner.popup] Failed to send STOP: ${e}`);
    showWarning("Encountered an issue stopping. Try again.");
  }
});

trialBtn?.addEventListener("click", async () => {
  try {
    await extpay.openTrialPage("30-minute");
    showWarning("Check your email to start your 30 minute trial.", "var(--ig-text)");
  } catch (e) {
    showWarning("Could not start trial. Please try again.", "red");
  }
});

payBtn?.addEventListener("click", async () => {
  try {
    await extpay.openPaymentPage();
  } catch (e) {
    showWarning("Could not open payment page. Please try again.", "red");
  }
});

cancelPaywallBtn?.addEventListener("click", () => {
  hidePaywall();
  resetWarning();
});

// Auto-handle trial start events
extpay.onTrialStarted.addListener(async () => {
  try {
    const user = await extpay.getUser();
    const ent = computeEntitlement(user);
    if (ent.state === "trial_active") {
      showWarning("Trial started. Running cleaner...", "var(--ig-text)");
      hidePaywall();
      await startCleaner({ mode: "trial", trialExpiresAt: ent.trialExpiresAt ?? null });
    }
  } catch (e) {
    console.log(`[IGCleaner.popup] onTrialStarted handler failed ${e}`);
  }
});

// Surface trial expiration notifications while popup is open
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "TRIAL_EXPIRED") {
    showPaywall("Your trial ended. Please purchase to continue.");
  }
});
