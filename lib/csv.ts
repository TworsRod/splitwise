const cell = (v: string | number) => {
  let s = String(v);
  // spreadsheet apps run text that starts with = + - @ as a formula; a leading quote keeps it as text
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n");
