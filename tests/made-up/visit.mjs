// A visit starts the only way it can: a moderator suggests it and the admin accepts. It uses nothing but the
// calls of the app, so the old-app check can copy this folder beside the tests of the last release.

/** Asks `inspector` for these squares of one parcel. Returns how many new requests were made. */
export async function visit(admin, moderator, inspector, squares) {
  if (!squares.length) return 0;
  const { parcel, photos } = squares[0];
  const reason = `زيارة للاختبار ${crypto.randomUUID().slice(0, 8)}`;
  await moderator.send("POST", "/suggestions", { parcel, squares: squares.map(({ x, y }) => ({ x, y })), reason });
  const { suggestions } = await admin.send("GET", "/suggestions");
  const made = suggestions.find((s) => s.reason === reason);
  return (await admin.send("POST", `/admin/suggestions/${made.id}`, { accept: true, inspector, photos })).made;
}
