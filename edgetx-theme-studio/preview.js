const screenLinks = Array.from(document.querySelectorAll(".screen-choice"));
const screenImage = document.getElementById("screen-image");
const screenLabel = document.getElementById("screen-label");
const previewStatus = document.getElementById("preview-status");

function showPreview(link) {
  for (const other of screenLinks) other.removeAttribute("aria-current");
  link.setAttribute("aria-current", "true");
  const name = link.querySelector("span").textContent;
  screenImage.src = link.getAttribute("href");
  screenImage.alt = link.dataset.alt;
  screenLabel.textContent = name;
  previewStatus.textContent = name + " preview selected.";
}

for (const [index, link] of screenLinks.entries()) {
  link.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    showPreview(link);
  });
  link.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const next = screenLinks[(index + offset + screenLinks.length) % screenLinks.length];
    next.focus();
    showPreview(next);
  });
}
