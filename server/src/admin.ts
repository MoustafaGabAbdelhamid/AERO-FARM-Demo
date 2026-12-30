// Only on the server: makes the admin, or gives an admin a new password.
//   npm run admin make <username> "<full name>"
//   npm run admin password <username>
import { owner, pool } from "./db.ts";
import { makePerson, newPassword, setPassword, USERNAME } from "./login.ts";
import { migrate } from "./migrate.ts";

const [what, username = "", ...name] = process.argv.slice(2);
if (!["make", "password"].includes(what ?? "") || !USERNAME.test(username)) {
  console.error('Use: npm run admin make <username> "<full name>"   or   npm run admin password <username>');
  process.exit(1);
}
await migrate();
const password = newPassword(14);
if (what === "make") {
  await makePerson({ fullName: name.join(" ").trim() || username, role: "admin", username, phone: null }, password);
} else {
  const [admin] = await owner("select id from public.profiles where username = $1 and role = 'admin'", [username]);
  if (!admin) throw new Error(`${username} is not an admin`);
  await setPassword(admin.id, password);
}
console.log(`\nUsername: ${username}\nPassword: ${password}\n\nIt is shown only once.`);
await pool.end();
process.exit(0);
