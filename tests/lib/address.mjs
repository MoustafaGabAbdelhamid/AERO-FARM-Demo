/** The tests make, change and delete things, so they run only against this computer. */
export function onlyLocal(address) {
  const { protocol, hostname } = new URL(address);
  if (!["http:", "https:"].includes(protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error(`The tests refuse to run against ${hostname}: it isn't this computer`);
  return address;
}
