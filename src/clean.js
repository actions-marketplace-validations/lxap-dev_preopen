// Repo content is untrusted: escape codes and invisible characters could hide a finding in a terminal or on the website.
export const clean = (s) => s.replace(/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u202A-\u202E\u2060-\u2069]+/g, (c) => (/^[\r\n\t]+$/.test(c) ? ' ' : '\uFFFD'));
