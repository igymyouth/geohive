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
});

})();
