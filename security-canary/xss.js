// SECURITY CANARY — DO NOT DEPLOY

export function renderPlayerMessage() {
  const message = document.location.href;

  document.write(message);
}
