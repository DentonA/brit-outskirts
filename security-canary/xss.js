export function renderPlayerMessage() {
  const message = document.location.href;
  const element = document.createElement("div");

  element.textContent = message;
  document.body.appendChild(element);
}
