// SECURITY CANARY — DO NOT DEPLOY

export function generatePassword() {
  const suffix = Math.random();
  const password = "PlayerPassword" + suffix;

  return password;
}
