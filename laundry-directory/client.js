const { normalizeCode, validCode, checkApiUrl, readClients, writeClients } = require('./store');

const HELP = `Clients of the company directory:
  node client.js list
  node client.js add <CODE> "<Company name>" <https://…/api/v1>
  node client.js set-url <CODE> <https://…/api/v1>
  node client.js disable <CODE>     stops new sign-ins to the panel and the owner app
  node client.js enable <CODE>`;

const run = ([command, rawCode, ...rest]) => {
  const clients = readClients();
  if (command === 'list') {
    const rows = Object.entries(clients);
    if (!rows.length) return 'No clients yet';
    return rows.map(([c, v]) => `${c.padEnd(20)} ${v.active === false ? 'OFF' : 'on '}  ${v.name}  ${v.apiUrl}`).join('\n');
  }
  if (!['add', 'set-url', 'disable', 'enable'].includes(command)) throw new Error(HELP);
  const code = normalizeCode(rawCode);
  if (!validCode(code)) throw new Error('A Company Code is 3 to 20 letters and digits, e.g. NCLEAN');
  const known = Object.hasOwn(clients, code);
  if (command === 'add') {
    if (known) throw new Error(`${code} is already used by ${clients[code].name}`);
    const [name, apiUrl] = rest;
    if (!name?.trim()) throw new Error('Give the company name, in quotes');
    const url = checkApiUrl(apiUrl);
    // Two codes for one server would show one client's data to the other
    const twin = Object.entries(clients).find(([, v]) => v.apiUrl === url);
    if (twin) throw new Error(`${twin[0]} already uses this server. Every client needs a server and database of its own.`);
    clients[code] = { name: name.trim(), apiUrl: url, active: true };
  } else {
    if (!known) throw new Error(`${code} is not in the list`);
    if (command === 'set-url') {
      const url = checkApiUrl(rest[0]);
      const twin = Object.entries(clients).find(([c, v]) => c !== code && v.apiUrl === url);
      if (twin) throw new Error(`${twin[0]} already uses this server. Every client needs a server and database of its own.`);
      clients[code].apiUrl = url;
    } else clients[code].active = command === 'enable';
  }
  writeClients(clients);
  return `${code}: saved`;
};

if (require.main === module) {
  try { console.log(run(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exitCode = 1; }
}

module.exports = run;
