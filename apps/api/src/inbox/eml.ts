/** Minimal .eml parser (headers + text/plain body + base64 attachments) — enough for the demo email channel. */
export function parseEml(raw: string) {
  const [headerPart, ...bodyParts] = raw.split(/\r?\n\r?\n/);
  const headers: Record<string, string> = {};
  let last = '';
  for (const line of headerPart.split(/\r?\n/)) {
    if (/^\s/.test(line) && last) headers[last] += ' ' + line.trim();
    else {
      const i = line.indexOf(':');
      if (i > 0) {
        last = line.slice(0, i).toLowerCase();
        headers[last] = line.slice(i + 1).trim();
      }
    }
  }
  const body = bodyParts.join('\n\n');
  const from = headers.from ?? '';
  const fromEmail = from.match(/<([^>]+)>/)?.[1] ?? from.match(/[\w.+-]+@[\w.-]+/)?.[0];
  const fromName = from.replace(/<[^>]+>/, '').replace(/"/g, '').trim() || undefined;
  const ct = headers['content-type'] ?? '';
  const boundary = ct.match(/boundary="?([^";]+)"?/)?.[1];
  let text = '';
  const attachments: { filename: string; mimeType: string; buffer: Buffer }[] = [];
  if (boundary) {
    for (const part of body.split(`--${boundary}`)) {
      const [ph, ...pb] = part.split(/\r?\n\r?\n/);
      if (!ph || !pb.length) continue;
      const pbody = pb.join('\n\n').trim();
      const ptype = ph.match(/content-type:\s*([^;\r\n]+)/i)?.[1]?.trim() ?? 'text/plain';
      const filename = ph.match(/filename="?([^";\r\n]+)"?/i)?.[1];
      const b64 = /content-transfer-encoding:\s*base64/i.test(ph);
      if (filename) attachments.push({ filename, mimeType: ptype, buffer: Buffer.from(pbody.replace(/\s+/g, ''), b64 ? 'base64' : 'utf8') });
      else if (ptype === 'text/plain' && !text) text = b64 ? Buffer.from(pbody, 'base64').toString('utf8') : pbody;
    }
  } else text = body.trim();
  return { subject: headers.subject, fromEmail, fromName, text: text.trim(), attachments };
}
