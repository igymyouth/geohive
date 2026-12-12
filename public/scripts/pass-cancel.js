// Extracted from src/pages/events/[slug]/pass.astro for CSP (no inline scripts).
(() => {
const btn = document.getElementById("cancel-reg-btn");
const feedback = document.getElementById("cancel-feedback");
const statusTag = document.getElementById("pass-status-tag");
btn?.addEventListener("click", async () => {
  const slug = btn.dataset.slug;
  const token = btn.dataset.token;
  if (!slug || !token) return;
  btn.disabled = true;
  try {
    const res = await fetch(`/api/events/${encodeURIComponent(slug)}/pass`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, action: "cancel" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      if (feedback) feedback.textContent = data.error || "Unable to cancel.";
      btn.disabled = false;
      return;
    }
    if (statusTag) {
      statusTag.textContent = "cancelled";
      statusTag.className = "tag tag--err";
    }
    if (feedback) feedback.textContent = "Your registration has been cancelled.";
    btn.remove();
  } catch {
    if (feedback) feedback.textContent = "Network error.";
    btn.disabled = false;
  }
});

})();
