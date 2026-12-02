const versions = document.getElementById("versions");
export const versionTab = document.getElementById("version-tab");
const versionLinks = document.getElementById("version-links");

export function setVersionsOpen(open) {
  versionTab.setAttribute("aria-expanded", String(open));
  versionLinks.inert = !open;
}

versionTab.addEventListener("click", () => setVersionsOpen(versionLinks.inert));
versionLinks.addEventListener("click", (event) => {
  if (!event.target.closest('a[aria-current="page"]')) return;
  event.preventDefault();
  setVersionsOpen(false);
  versionTab.focus();
});
document.addEventListener("pointerdown", (event) => {
  if (!versions.contains(event.target)) setVersionsOpen(false);
});
versions.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !versionLinks.inert) {
    setVersionsOpen(false);
    versionTab.focus();
  }
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) setVersionsOpen(false);
});
