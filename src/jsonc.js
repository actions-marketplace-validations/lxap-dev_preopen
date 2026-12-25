// Editors accept comments and trailing commas in these files, so JSON.parse alone would miss them.
export function parseJsonc(text) {
  const tokens = /"(?:\\.|[^"\\])*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\//g;
  const noComments = text.replace(/^\uFEFF/, '').replace(tokens, (t) => (t[0] === '"' ? t : ' '));
  const noCommas = noComments.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (t) => (t[0] === '"' ? t : ''));
  return JSON.parse(noCommas);
}
