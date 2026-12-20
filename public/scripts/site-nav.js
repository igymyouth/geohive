// Extracted from src/components/Nav.astro for CSP (no inline scripts).
(() => {
const navHeader = document.querySelector(".site-nav");
const navToggle = navHeader?.querySelector(".nav-toggle");
const setMenuOpen = (open) => {
  if (!navHeader || !navToggle) return;
  navHeader.classList.toggle("is-menu-open", open);
  navToggle.setAttribute("aria-expanded", String(open));
};
navToggle?.addEventListener("click", () => {
  const open = !navHeader?.classList.contains("is-menu-open");
  setMenuOpen(open);
});
navHeader?.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && navHeader.classList.contains("is-menu-open")) {
    setMenuOpen(false);
    navToggle?.focus();
  }
});
document.addEventListener("click", (e) => {
  const target = e.target;
  if (!target.closest(".site-nav")) setMenuOpen(false);
  // Close the account menu when clicking anywhere outside it.
  const acct = document.querySelector(".acct[open]");
  if (acct && !target.closest(".acct")) acct.removeAttribute("open");
});
document.addEventListener("keydown", (e) => {
  const acct = document.querySelector(".acct[open]");
  if (e.key === "Escape" && acct) {
    acct.removeAttribute("open");
    acct.querySelector("summary")?.focus();
  }
});
// Opening the account menu closes the phone menu, and vice versa.
document.querySelector(".acct")?.addEventListener("toggle", (e) => {
  if (e.target.open) setMenuOpen(false);
});
navToggle?.addEventListener("click", () => document.querySelector(".acct")?.removeAttribute("open"));
// Sign out from the account menu: end the GeoHive session, then go to sign-in.
document.querySelector("[data-signout]")?.addEventListener("click", async () => {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } finally {
    window.location.href = "/login";
  }
});
// Menu links to dashboard sections close the menu (same-page hash changes).
document.querySelectorAll(".acct-menu a").forEach((a) =>
  a.addEventListener("click", () => document.querySelector(".acct")?.removeAttribute("open")),
);

})();
