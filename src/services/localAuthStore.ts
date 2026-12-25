/**
 * TEMPORARY IN-MEMORY DEV AUTH STORE
 * ---------------------------------------------------------------------------
 * Per security rules, passwords and sensitive authentication secrets are NEVER
 * written to localStorage or serialized into browser persistence.
 * Replace this module with HttpOnly-cookie backend auth endpoints in production.
 */
const devCredentialMap = new Map<string, string>([
  ['admin@robotics.edu', 'Password@123'],
  ['divyanshi@robotics.edu', 'Password@123'],
  ['shiyual@robotics.edu', 'Password@123'],
  ['ananya@robotics.edu', 'Password@123'],
  ['vikram@robotics.edu', 'Password@123'],
  ['diya@robotics.edu', 'Password@123'],
  ['kabir@robotics.edu', 'Password@123'],
  ['sneha@robotics.edu', 'Password@123'],
  ['arjun@robotics.edu', 'Password@123'],
  ['ishita@robotics.edu', 'Password@123'],
  ['siddharth@robotics.edu', 'Password@123'],
  ['pranav@robotics.edu', 'Password@123'],
  ['devansh@robotics.edu', 'Password@123'],
  ['karan@robotics.edu', 'Password@123'],
]);

export function verifyDevPassword(email: string, password: string): boolean {
  const key = email.trim().toLowerCase();
  const stored = devCredentialMap.get(key);
  if (stored === undefined) return false;
  return stored === password;
}

export function setDevPassword(email: string, password: string): void {
  devCredentialMap.set(email.trim().toLowerCase(), password);
}

export function hasDevCredential(email: string): boolean {
  return devCredentialMap.has(email.trim().toLowerCase());
}
