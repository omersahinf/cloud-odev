/** Reads required settings and fails at startup when one is missing. */
export const requireEnv = (names, env = process.env) => {
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  return Object.fromEntries(names.map((name) => [name, env[name]]));
};
