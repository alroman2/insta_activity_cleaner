import ExtPay from "extpay";

const extpay = ExtPay('igcleaner');
extpay.startBackground();

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "TRIAL_EXPIRED") {
    // Nudges the user to complete purchase once the trial ends mid-run
    extpay.openPaymentPage();
  }
});
